import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { VARIANTS } from './transfer.mjs'

// 為已匯入的照片補上 w1600／w2400 大圖（取自原站備份），讓寬螢幕的滿版照片不會模糊。
// 先執行 npm run cf:backup，本程式以最新一份已驗證的匯出當作遠端副本試跑並逐張核對；
// 加 --remote 才寫入遠端，寫入前後都比對遠端與副本一致。只新增大圖，不改其他內容。
const config = 'cloudflare/wrangler.jsonc'
const name = 'nantiangong-preview'
const LARGE = ['w1600', 'w2400']
const PART = 45000
const opts = new Set(process.argv.slice(2))
for (const key of opts) assert.ok(['--remote'].includes(key), '不支援的參數')

const sha = (buf) => createHash('sha256').update(buf).digest('hex')
const text = (value) => "'" + String(value).replaceAll("'", "''") + "'"

/** WebP 檔頭的寬高（VP8X／VP8／VP8L 三種格式） */
function webpSize(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF')
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP')
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) }
  if (chunk === 'VP8 ') {
    assert.equal(buf.readUIntBE(23, 3), 0x9d012a)
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    assert.equal(buf[20], 0x2f)
    const bits = buf.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  throw new Error('無法判讀 WebP 尺寸')
}

// 原站備份：依 manifest 找出每張照片各尺寸的檔案，讀取時核對 SHA-256
const root = resolve(process.env.CF_BACKUP_PATH ?? '')
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'))
assert.equal(manifest.format, 'nantiangong-backup')
const backup = new Map()
for (const file of manifest.files) {
  const match = /^media\/variants\/[0-9a-f]{2}\/([0-9a-f-]{36})\/(w\d+)-[0-9a-f]+\.webp$/.exec(file.path)
  if (!match) continue
  const sizes = backup.get(match[1]) ?? {}
  assert.ok(!sizes[match[2]], '備份中同一尺寸有多個檔案：' + file.path)
  sizes[match[2]] = file
  backup.set(match[1], sizes)
}
function readBackup(file) {
  const buffer = readFileSync(resolve(root, file.path))
  assert.equal(buffer.length, file.bytes)
  assert.equal(sha(buffer), file.sha256)
  return buffer
}

// 遠端副本：最新一份 verified.json 與 preview.sql 雜湊相符的雲端匯出
const exports = resolve(process.env.LOCALAPPDATA || homedir(), 'nantiangong', 'd1-backups')
const latest = readdirSync(exports)
  .filter((dir) => existsSync(resolve(exports, dir, 'verified.json')))
  .sort()
  .at(-1)
assert.ok(latest, '找不到已驗證的雲端匯出，請先執行 npm run cf:backup')
const dump = readFileSync(resolve(exports, latest, 'preview.sql'))
assert.equal(sha(dump), JSON.parse(readFileSync(resolve(exports, latest, 'verified.json'), 'utf8')).sha256)
const db = new DatabaseSync(':memory:')
db.exec('PRAGMA foreign_keys=OFF;')
db.exec(dump.toString('utf8'))
db.exec('PRAGMA foreign_keys=ON;')
if (!db.prepare("SELECT sql FROM sqlite_master WHERE name='thumbnails'").get().sql.includes('w1600')) {
  db.exec(readFileSync('cloudflare/migrations/0005_large_images.sql', 'utf8'))
}
console.log('遠端副本', latest)

// 兩邊共用的比對摘要：照片、檔案清單與縮圖總量
const signature = `SELECT (SELECT COUNT(*) FROM media) AS media,(SELECT COUNT(*) FROM files) AS files,
 (SELECT COUNT(*) FROM thumbnails) AS parts,(SELECT COALESCE(SUM(length(data)),0) FROM thumbnails) AS bytes,
 (SELECT group_concat(k,',') FROM (SELECT media_id||':'||variant||':'||sha256 AS k FROM files ORDER BY k)) AS list`
const before = { ...db.prepare(signature).get() }

// 每張照片一組 SQL：先檔案與分段資料，最後才把大圖加入照片資訊（公開頁面依此列出 srcset）
const groups = []
const skipped = []
let added = 0
let addedBytes = 0
const filesOf = db.prepare('SELECT variant,sha256 FROM files WHERE media_id=?')
for (const { id, detail: raw } of db.prepare('SELECT id,detail FROM media ORDER BY created,id').all()) {
  assert.match(id, /^[0-9a-f-]{36}$/)
  const detail = JSON.parse(raw)
  const have = new Map(filesOf.all(id).map((f) => [f.variant, f.sha256]))
  const sizes = backup.get(id)
  if (!sizes?.w960 || sizes.w960.sha256 !== have.get('w960')) {
    skipped.push(id)
    continue
  }
  // 備份的 w960 必須與遠端完全相同，並用它核對檔頭尺寸的判讀
  const preview = detail.variants.find((v) => v.variant === 'w960')
  assert.deepEqual(webpSize(readBackup(sizes.w960)), { width: preview.width, height: preview.height })
  const sql = []
  const entries = []
  for (const variant of LARGE) {
    const file = sizes[variant]
    assert.ok(file, '備份缺少 ' + variant + '：' + id)
    const buffer = readBackup(file)
    const { width, height } = webpSize(buffer)
    assert.ok(Math.max(width, height) <= Number(variant.slice(1)))
    if (!have.has(variant)) {
      sql.push(
        `INSERT INTO files(media_id,variant,object_key,mime,bytes,sha256) VALUES(${[id, variant, file.path.replace(/^media\//, ''), 'image/webp']
          .map(text)
          .join(',')},${buffer.length},${text(file.sha256)});`,
      )
      for (let offset = 0; offset < buffer.length; offset += PART) {
        const hex = buffer.subarray(offset, offset + PART).toString('hex')
        sql.push(`INSERT INTO thumbnails(media_id,variant,part,data) VALUES(${text(id)},${text(variant)},${offset / PART},X'${hex}');`)
      }
      added += 1
      addedBytes += buffer.length
    } else assert.equal(have.get(variant), file.sha256)
    if (!detail.variants.some((v) => v.variant === variant))
      entries.push({ variant, width, height, bytes: buffer.length, url: '/media/' + id + '/' + variant })
  }
  if (entries.length) {
    const largest = [...detail.variants, ...entries].reduce((a, b) => (b.width > a.width ? b : a))
    const append = entries.map((e) => `'$.variants[#]',json(${text(JSON.stringify(e))})`).join(',')
    sql.push(
      `UPDATE media SET detail=json_set(json_insert(detail,${append}),'$.width',${largest.width},'$.height',${largest.height}) WHERE id=${text(id)};`,
    )
  }
  if (sql.length) groups.push(sql)
}
const statements = groups.flat()
assert.ok(
  statements.every((s) => Buffer.byteLength(s) < 99000),
  '單筆 SQL 超出 D1 限制',
)

// 在副本執行並逐項核對：關聯、每個檔案的雜湊、照片資訊列出四種尺寸
db.exec(statements.join('\n'))
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
const parts = db.prepare('SELECT data FROM thumbnails WHERE media_id=? AND variant=? ORDER BY part')
for (const f of db.prepare('SELECT * FROM files').iterate()) {
  const bytes = Buffer.concat(parts.all(f.media_id, f.variant).map((p) => p.data))
  assert.equal(bytes.length, f.bytes)
  assert.equal(sha(bytes), f.sha256)
}
for (const { id, detail } of db.prepare('SELECT id,detail FROM media').all()) {
  if (skipped.includes(id)) continue
  const { variants, width, height } = JSON.parse(detail)
  assert.deepEqual(
    variants.map((v) => v.variant),
    VARIANTS,
  )
  for (const v of variants) {
    assert.equal(v.url, '/media/' + id + '/' + v.variant)
    assert.equal(db.prepare('SELECT bytes FROM files WHERE media_id=? AND variant=?').get(id, v.variant).bytes, v.bytes)
  }
  assert.deepEqual({ width, height }, { width: variants.at(-1).width, height: variants.at(-1).height })
}
const after = { ...db.prepare(signature).get() }
db.close()
const size = statements.reduce((n, s) => n + Buffer.byteLength(s) + 1, 0)
console.log('副本試跑與核對通過', {
  photos: groups.length,
  files: added,
  bytes: addedBytes,
  sql: size,
  skipped,
  before: { ...before, list: undefined },
  after: { ...after, list: undefined },
})

if (opts.has('--remote') && groups.length) {
  const target = JSON.parse(readFileSync(config, 'utf8'))
  assert.equal(target.name, name)
  assert.equal(target.d1_databases[0].database_id, '87b8a8cf-45f8-4c72-8e32-431476723b5f')
  const cli = (...args) =>
    execFileSync(
      process.execPath,
      [resolve('node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', name, '--config', config, '--remote', '--yes', ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOAD_DOT_ENV: 'false', WRANGLER_SEND_METRICS: 'false' },
        maxBuffer: 8000000,
      },
    )
  const query = (sql) => JSON.parse(cli('--command', sql, '--json'))[0].results[0]
  assert.equal(query("SELECT COUNT(*) AS n FROM d1_migrations WHERE name='0005_large_images.sql'").n, 1, '請先套用 0005 migration')
  assert.deepEqual(query(signature), before, '遠端與副本不一致，請重新執行 npm run cf:backup')
  // 每個檔案約 25 MB，一張照片的 SQL 不拆到兩個檔案
  const batches = [[]]
  let used = 0
  for (const sql of groups) {
    const bytes = sql.reduce((n, s) => n + Buffer.byteLength(s) + 1, 0)
    if (used && used + bytes > 25000000) {
      batches.push([])
      used = 0
    }
    batches.at(-1).push(...sql)
    used += bytes
  }
  const dir = await mkdtemp(join(tmpdir(), 'ntg-large-'))
  try {
    for (const [index, batch] of batches.entries()) {
      const path = join(dir, 'large-' + index + '.sql')
      await writeFile(path, batch.join('\n'), { mode: 0o600, flag: 'wx' })
      try {
        cli('--file', path)
      } finally {
        await unlink(path)
      }
      console.log('已寫入', index + 1, '/', batches.length)
    }
  } finally {
    await rmdir(dir)
  }
  assert.deepEqual(query(signature), after, '寫入後遠端與副本不一致')
  console.log('遠端大圖寫入及核對成功，請再執行 npm run cf:backup 逐張核對 SHA-256')
}
