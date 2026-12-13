import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { sampleRows } from './fixtures.mjs'
import { fromDrill } from './transfer.mjs'

const config = 'cloudflare/wrangler.jsonc'
const name = 'nantiangong-preview'
const opts = new Set(process.argv.slice(2))
for (const key of opts) assert.ok(['--backup-copy', '--remote'].includes(key), '不支援的參數')
const rows = opts.has('--backup-copy') ? await fromDrill() : sampleRows()
function literal(value) {
  if (value === null) return 'NULL'
  if (value instanceof Uint8Array) return "X'" + Buffer.from(value).toString('hex') + "'"
  if (Number.isSafeInteger(value)) return String(value)
  assert.ok(typeof value === 'string' && !value.includes('\0'))
  return "'" + value.replaceAll("'", "''") + "'"
}
const sql = []
for (const table of ['entries', 'revisions', 'media', 'files', 'thumbnails']) {
  for (const row of rows[table] ?? []) {
    const values = Object.values(row).map(literal).join(',')
    sql.push('INSERT INTO ' + table + '(' + Object.keys(row).join(',') + ') VALUES(' + values + ');')
  }
}
for (const [revision, id] of rows.published) {
  sql.push('UPDATE entries SET published_id=' + literal(revision) + ' WHERE id=' + literal(id) + ';')
}
assert.ok(
  sql.every((s) => Buffer.byteLength(s) < 99000),
  '單筆 SQL 超出 D1 限制',
)
const database = new DatabaseSync(':memory:')
for (const file of readdirSync('cloudflare/migrations').sort())
  database.exec(readFileSync('cloudflare/migrations/' + file, 'utf8'))
const script = sql.join('\n')
database.exec(script)
assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
const fileParts = database.prepare('SELECT data FROM thumbnails WHERE media_id=? AND variant=? ORDER BY part')
for (const file of rows.files ?? []) {
  const data = Buffer.concat(fileParts.all(file.media_id, file.variant).map((p) => p.data))
  assert.equal(createHash('sha256').update(data).digest('hex'), file.sha256)
}
const stats = `SELECT (SELECT COUNT(*) FROM entries) AS entries,(SELECT COUNT(*) FROM revisions) AS revisions,
 (SELECT COUNT(*) FROM media) AS images,(SELECT COUNT(*) FROM files) AS files,
 (SELECT COALESCE(SUM(length(data)),0) FROM thumbnails) AS bytes,
 (SELECT COUNT(*) FROM entries WHERE published_id IS NOT NULL) AS published`
const expected = { ...database.prepare(stats).get() }
console.log('本機 SQLite 匯入與校驗通過', expected)
database.close()

// 初次部署專用。只能填入指定的空白預覽資料庫，絕不清空遠端或把 SQL 寫入專案。
if (opts.has('--remote')) {
  const target = JSON.parse(readFileSync(config, 'utf8'))
  assert.equal(target.name, name)
  assert.equal(target.d1_databases[0].database_id, '87b8a8cf-45f8-4c72-8e32-431476723b5f')
  const cli = (...args) =>
    execFileSync(
      process.execPath,
      [resolve('node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', name, '--config', config, '--remote', '--yes', ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOAD_DOT_ENV: 'false' },
        maxBuffer: 2000000,
      },
    )
  const counts = () => JSON.parse(cli('--command', stats, '--json'))[0].results[0]
  assert.ok(
    Object.values(counts()).every((v) => v === 0),
    '目的地已有內容，停止匯入',
  )
  const dir = await mkdtemp(join(tmpdir(), 'ntg-preview-'))
  const path = join(dir, 'initial.sql')
  try {
    await writeFile(path, script, { mode: 0o600, flag: 'wx' })
    cli('--file', path)
    assert.deepEqual(counts(), expected)
    console.log('D1 匯入及筆數核對成功')
  } finally {
    await unlink(path)
    await rmdir(dir)
  }
}
