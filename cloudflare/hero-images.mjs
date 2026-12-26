import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import yauzl from 'yauzl'

// 首頁主視覺高解析版：從原檔（相機原始 JPEG）產生 hero-{焦點}-{寬} 橫幅與 hero-full-{寬} 整張圖，上傳到預覽站 D1。
// 預設只試跑：產生的 WebP、SQL 與摘要寫到系統暫存資料夾，遠端只讀取。加 --apply 才寫入遠端（須先套用 0007 migration，
// 並先執行 npm run cf:backup：以最新一份已驗證的匯出當副本試跑並逐檔核對，寫入前後都比對遠端與副本一致）。
// 用法：node cloudflare/hero-images.mjs [原檔資料夾] [--apply] [--prune]
//       node cloudflare/hero-images.mjs [原檔資料夾] --static
//   --static 只重做 cloudflare/hero-static/（寬螢幕用的 AVIF 橫幅與模糊預覽圖，隨網站部署），不寫入遠端。
//            首頁換照片或焦點後要重做並重新部署；沒重做時網站自動改用 D1 裡的 hero-*
//   --prune  一併刪除這張照片不在本次清單中的 hero-*（例如換了 focalY 後舊焦點的橫幅）
// 原檔資料夾是唯一一份原始檔：只以唯讀方式開啟 ZIP，把需要的那一張解壓到記憶體，絕不寫入、移動或刪除其中任何檔案。

// 與 apps/api/src/modules/content/public-image.ts 相同（.mjs 無法匯入 TS；cloudflare/hero-images.test.mjs 核對兩邊一致）
export const HERO_WIDE_ASPECT = 4 / 3
export const HERO_WIDE_WIDTHS = [1920, 2880, 3840]
export const HERO_FULL_WIDTHS = [2400]
export const HERO_WEBP_QUALITY = 82
const HERO_VARIANT_PATTERN = /^hero-(full|\d{4})-(\d{3,5})$/

export function heroFocalKey(focalY) {
  const value = Number.isFinite(focalY) ? Math.min(1, Math.max(0, focalY)) : 0.5
  return String(Math.round(value * 1000)).padStart(4, '0')
}
export function heroVariantName(focalKey, width) {
  return `hero-${focalKey}-${Math.round(width)}`
}
export function parseHeroVariant(name) {
  const match = HERO_VARIANT_PATTERN.exec(name)
  return match === null ? null : { focalKey: match[1], width: Number(match[2]) }
}

/**
 * 要產生的衍生圖與裁切框（不放大）。width／height 為原檔轉正後的尺寸，largest 為一般衍生圖的最大寬度。
 * 直式或接近方形（比 4:3 窄）：取全寬依 focalY（四捨五入到名稱用的千分位）裁成 4:3 橫幅，另做 HERO_FULL_WIDTHS 整張圖；
 * 橫式：不裁，整張圖做 HERO_WIDE_WIDTHS（＋原圖寬）。
 */
export function planHero({ width: W, height: H, focalY, largest }) {
  assert.ok([W, H].every((n) => Number.isSafeInteger(n) && n > 0), '原圖尺寸不正確')
  const key = heroFocalKey(focalY)
  const top = HERO_WIDE_WIDTHS.at(-1)
  const wide = [...HERO_WIDE_WIDTHS.filter((w) => w < W), ...(W > top ? [W] : [])]
  const full = (w) => ({ variant: heroVariantName('full', w), width: w, height: Math.round((w * H) / W), crop: null })
  if (W / H >= HERO_WIDE_ASPECT) return { key, items: wide.map(full) }
  const band = Math.round((W * 3) / 4)
  const crop = { left: 0, top: Math.round((H - band) * (Number(key) / 1000)), width: W, height: band }
  const bands = W <= HERO_WIDE_WIDTHS[0] ? [W] : wide
  return {
    key,
    items: [
      ...bands.map((w) => ({ variant: heroVariantName(key, w), width: w, height: Math.round((w * 3) / 4), crop })),
      ...HERO_FULL_WIDTHS.filter((w) => largest < w && w < W).map(full),
    ],
  }
}

/*
 * 照片裡看得到信眾手寫姓名、出生年的位置（紅色牌位下半部、供桌上的紙條），以原檔轉正後的像素標示 [左, 上, 寬, 高]。
 * 高解析版放大後讀得出來，產生前先把這幾小塊的字柔化；原始檔只讀不改。換主視覺照片時要重新檢查並補上位置。
 */
export const HERO_REDACT = {
  'F4X50109.jpg': {
    width: 5046,
    height: 7572,
    areas: [
      [4512, 3428, 172, 216],
      [4918, 3466, 128, 232],
      [4184, 3402, 48, 50],
      [602, 3044, 192, 182],
      [862, 4678, 88, 90],
    ],
  },
}
const REDACT_CELL = 42
const REDACT_FEATHER = 7

/** 把指定範圍的字柔化：先縮到比筆畫還粗的格子再放大（讀不回原字），邊緣羽化融入原圖。範圍以外的像素不變 */
export async function redactNames(input, plan) {
  if (!plan) return input
  const image = sharp(input, { failOn: 'error', limitInputPixels: false, autoOrient: true })
  const { data, info } = await image.removeAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height], [plan.width, plan.height], '柔化姓名的位置與這張原檔的尺寸不符')
  const raw = { width: info.width, height: info.height, channels: info.channels }
  const patches = await Promise.all(
    plan.areas.map(async ([left, top, width, height]) => {
      const small = await sharp(data, { raw, limitInputPixels: false })
        .extract({ left, top, width, height })
        .resize({ width: Math.max(2, Math.round(width / REDACT_CELL)), height: Math.max(2, Math.round(height / REDACT_CELL)), fit: 'fill' })
        .png()
        .toBuffer()
      const inset = REDACT_FEATHER * 1.5
      const mask = Buffer.from(
        `<svg width="${width}" height="${height}"><defs><filter id="f" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${REDACT_FEATHER / 2}"/></filter></defs>` +
          `<rect x="${inset}" y="${inset}" width="${width - inset * 2}" height="${height - inset * 2}" rx="${REDACT_FEATHER}" fill="#fff" filter="url(#f)"/></svg>`,
      )
      const patch = await sharp(small).resize({ width, height, fit: 'fill', kernel: 'cubic' }).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer()
      return { input: patch, left, top }
    }),
  )
  return sharp(data, { raw, limitInputPixels: false }).composite(patches).removeAlpha().png({ compressionLevel: 1 }).toBuffer()
}

/** 依清單產生一張 WebP：先依 EXIF 轉正（同 sharp .rotate()），再裁切、縮小；不保留中繼資料，輸出 sRGB */
export async function renderHero(input, item) {
  let image = sharp(input, { failOn: 'error', limitInputPixels: false, autoOrient: true })
  if (item.crop) image = image.extract(item.crop)
  const { data, info } = await image
    .resize({ width: item.width, height: item.height, fit: 'fill', withoutEnlargement: true })
    .webp({ quality: HERO_WEBP_QUALITY })
    .toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height], [item.width, item.height], item.variant + ' 尺寸不符')
  return data
}

// 隨網站部署的 AVIF 橫幅：一般電腦螢幕也用 2880（縮小顯示，細節比 1920 清楚），4K 螢幕用 3840
export const HERO_STATIC_WIDTHS = [2880, 3840]
export const HERO_AVIF_QUALITY = 50

/** 產生靜態檔與 manifest 內容（不寫檔）；橫式照片不裁切，沒有橫幅可做 */
export async function renderStatic(input, { mediaId, key, items }) {
  const bands = items.filter((item) => item.crop && HERO_STATIC_WIDTHS.includes(item.width))
  const files = await Promise.all(
    bands.map(async (item) => {
      const data = await sharp(input, { failOn: 'error', limitInputPixels: false, autoOrient: true })
        .extract(item.crop)
        .resize({ width: item.width, height: item.height, fit: 'fill', withoutEnlargement: true })
        .avif({ quality: HERO_AVIF_QUALITY, effort: 4 })
        .toBuffer()
      return { name: `${item.variant}.${sha(data).slice(0, 12)}.avif`, width: item.width, data }
    }),
  )
  const tiny = await sharp(input, { failOn: 'error', limitInputPixels: false, autoOrient: true }).resize({ width: 40 }).blur(0.8).webp({ quality: 50 }).toBuffer()
  return { mediaId, focalKey: key, placeholder: 'data:image/webp;base64,' + tiny.toString('base64'), files }
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex')
const text = (value) => "'" + String(value).replaceAll("'", "''") + "'"
const PART = 45000
const config = 'cloudflare/wrangler.jsonc'
const name = 'nantiangong-preview'
const root = fileURLToPath(new URL('../', import.meta.url))

// ZIP 以唯讀方式開啟（yauzl 只用 fs.open 'r'），逐一檢查項目；visit 回傳 true 時讀出該項目內容
function scanZip(path, visit) {
  return new Promise((done, fail) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (error, zip) => {
      if (error) return fail(error)
      const finish = (callback) => (value) => {
        zip.close()
        callback(value)
      }
      zip.on('error', finish(fail))
      zip.on('end', finish(done))
      zip.on('entry', (entry) => {
        if (!visit(entry)) return zip.readEntry()
        zip.openReadStream(entry, (err, stream) => {
          if (err) return finish(fail)(err)
          const chunks = []
          stream.on('data', (chunk) => chunks.push(chunk))
          stream.on('error', finish(fail))
          stream.on('end', () => {
            const buffer = Buffer.concat(chunks)
            assert.equal(buffer.length, entry.uncompressedSize, '解壓後大小不符')
            assert.equal(crc32(buffer) >>> 0, entry.crc32 >>> 0, '解壓後 CRC32 不符')
            finish(done)(buffer)
          })
        })
      })
      zip.readEntry()
    })
  })
}

/** 在原檔資料夾的 ZIP 中找檔名相同的項目（例如 '12_1 神明形象照/F4X50109.jpg'），讀進記憶體 */
async function findOriginal(dir, filename) {
  const zips = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.zip'))
    .map((d) => join(dir, d.name))
    .sort()
  const found = []
  for (const zip of zips)
    await scanZip(zip, (entry) => {
      if (entry.fileName.split('/').at(-1) === filename) found.push({ zip, entry: entry.fileName, crc: entry.crc32, size: entry.uncompressedSize })
      return false
    })
  assert.ok(found.length, `在 ${dir} 的 ${zips.length} 個 ZIP 中找不到 ${filename}`)
  assert.ok(
    found.every((f) => f.crc === found[0].crc && f.size === found[0].size),
    '多個 ZIP 項目同名但內容不同：' + found.map((f) => f.zip + ' → ' + f.entry).join('、'),
  )
  const buffer = await scanZip(found[0].zip, (entry) => entry.fileName === found[0].entry)
  assert.ok(Buffer.isBuffer(buffer), '讀取原檔失敗')
  return { ...found[0], buffer }
}

// 兩邊共用的比對摘要：照片、檔案清單與縮圖總量（與 large-images.mjs 相同）
const signature = `SELECT (SELECT COUNT(*) FROM media) AS media,(SELECT COUNT(*) FROM files) AS files,
 (SELECT COUNT(*) FROM thumbnails) AS parts,(SELECT COALESCE(SUM(length(data)),0) FROM thumbnails) AS bytes,
 (SELECT group_concat(k,',') FROM (SELECT media_id||':'||variant||':'||sha256 AS k FROM files ORDER BY k)) AS list`
const heroOf = `SELECT r.id AS revision,json_extract(r.payload,'$.heroImage') AS hero FROM entries e
 JOIN revisions r ON r.id=e.published_id WHERE e.kind='HOME' AND e.archived IS NULL`

async function main() {
  const args = process.argv.slice(2)
  const flags = new Set(args.filter((a) => a.startsWith('--')))
  const dirs = args.filter((a) => !a.startsWith('--'))
  for (const flag of flags) assert.ok(['--apply', '--prune', '--static'].includes(flag), '不支援的參數 ' + flag)
  assert.ok(dirs.length <= 1, '只能指定一個原檔資料夾')
  assert.ok(!flags.has('--static') || flags.size === 1, '--static 不能與其他參數一起使用')
  const apply = flags.has('--apply')
  sharp.cache(false)
  const assets = resolve(dirs[0] ?? join(homedir(), 'nantiangong-original-assets'))
  assert.ok(existsSync(assets), '找不到原檔資料夾 ' + assets)

  const target = JSON.parse(readFileSync(resolve(root, config), 'utf8'))
  assert.equal(target.name, name)
  assert.equal(target.d1_databases[0].database_id, '87b8a8cf-45f8-4c72-8e32-431476723b5f')
  const cli = (...more) =>
    execFileSync(process.execPath, [resolve(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', name, '--config', config, '--remote', ...more], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOAD_DOT_ENV: 'false', WRANGLER_SEND_METRICS: 'false' },
      maxBuffer: 64000000,
    })
  // 試跑時遠端只執行 SELECT
  const query = (sql) => {
    assert.match(sql.trimStart(), /^SELECT /)
    return JSON.parse(cli('--command', sql, '--json')).map((r) => r.results)
  }

  // 遠端：已發布的首頁主視覺、照片資訊、這張照片現有的檔案、縮圖表是否已允許 hero-*、比對摘要
  const read = () => {
    const [[home]] = query(heroOf)
    assert.ok(home?.hero, '已發布的首頁沒有主視覺')
    const hero = JSON.parse(home.hero)
    assert.match(hero.mediaId, /^[0-9a-f-]{36}$/i)
    const id = hero.mediaId.toLowerCase()
    const [[media], files, [schema], [sig]] = query(
      `SELECT detail FROM media WHERE id=${text(id)}; SELECT variant,object_key,bytes,sha256 FROM files WHERE media_id=${text(id)} ORDER BY variant;` +
        ` SELECT sql FROM sqlite_master WHERE name='thumbnails'; ${signature}`,
    )
    assert.ok(media, '找不到首頁主視覺的照片 ' + id)
    return { revision: home.revision, hero: { mediaId: id, focalY: hero.focalY }, detail: JSON.parse(media.detail), files, schema: schema.sql, sig }
  }
  const remote = read()
  const { detail, hero } = remote
  assert.equal(detail.status, 'READY', '照片尚未完成處理')
  assert.equal(detail.trashedAt, null, '照片在回收桶中')
  const filename = String(detail.originalFilename ?? '')
  assert.ok(filename && !/[\\/]/.test(filename), '照片沒有可用的原檔名')
  const largest = Math.max(...detail.variants.map((v) => v.width))
  console.log('首頁主視覺', { media: hero.mediaId, revision: remote.revision, focalY: hero.focalY, originalFilename: filename, largest })

  // 原檔：轉正後尺寸、色彩空間
  const original = await findOriginal(assets, filename)
  const meta = await sharp(original.buffer, { failOn: 'error', limitInputPixels: false }).metadata()
  const { width, height } = meta.autoOrient
  console.log('原檔', {
    zip: original.zip,
    entry: original.entry,
    bytes: original.buffer.length,
    sha256: sha(original.buffer),
    size: width + '×' + height,
    format: meta.format,
    space: meta.space,
    icc: !!meta.icc,
    orientation: meta.orientation ?? 1,
  })

  const { key, items } = planHero({ width, height, focalY: hero.focalY, largest })
  const redact = HERO_REDACT[filename]
  if (!redact) console.warn('這張照片沒有設定要柔化的姓名位置（HERO_REDACT）。請放大檢查牌位、紙條上是否看得到信眾姓名')
  const source = await redactNames(original.buffer, redact)
  if (flags.has('--static')) {
    const result = await renderStatic(source, { mediaId: hero.mediaId, key, items })
    const dir = resolve(root, 'cloudflare/hero-static')
    mkdirSync(dir, { recursive: true })
    // 只清除這個腳本自己產生的舊檔
    for (const old of readdirSync(dir)) if (/^hero-\d{4}-\d+\.[0-9a-f]{12}\.avif$/.test(old)) unlinkSync(join(dir, old))
    for (const file of result.files) writeFileSync(join(dir, file.name), file.data)
    const manifest = { ...result, files: result.files.map(({ name, width }) => ({ name, width })) }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    console.table(result.files.map(({ name, data }) => ({ name, bytes: data.length })))
    return console.log('已更新 cloudflare/hero-static，模糊預覽', result.placeholder.length, 'bytes；未寫入遠端')
  }
  const out = join(tmpdir(), 'ntg-hero-' + new Date().toISOString().replaceAll(':', '-'))
  mkdirSync(out, { recursive: true })
  const have = new Map(remote.files.map((f) => [f.variant, f]))
  const id = hero.mediaId
  const groups = []
  const summary = []
  for (const item of items) {
    const buffer = await renderHero(source, item)
    const hash = sha(buffer)
    writeFileSync(join(out, item.variant + '.webp'), buffer)
    const existing = have.get(item.variant)
    const status = !existing ? 'new' : existing.sha256 === hash ? 'same' : 'replace'
    summary.push({ variant: item.variant, size: item.width + '×' + item.height, bytes: buffer.length, status, crop: item.crop, sha256: hash })
    if (status === 'same') continue
    const sql = []
    if (existing) sql.push(...remove(id, item.variant))
    const objectKey = `variants/${id.slice(0, 2)}/${id}/${item.variant}-${hash.slice(0, 12)}.webp`
    sql.push(`INSERT INTO files(media_id,variant,object_key,mime,bytes,sha256) VALUES(${[id, item.variant, objectKey, 'image/webp'].map(text).join(',')},${buffer.length},${text(hash)});`)
    for (let offset = 0; offset < buffer.length; offset += PART) {
      const hex = buffer.subarray(offset, offset + PART).toString('hex')
      sql.push(`INSERT INTO thumbnails(media_id,variant,part,data) VALUES(${text(id)},${text(item.variant)},${offset / PART},X'${hex}');`)
    }
    groups.push(sql)
  }
  // 其他焦點的橫幅等不在本次清單的 hero-*：預設只列出，加 --prune 才刪除
  const stale = remote.files.filter((f) => parseHeroVariant(f.variant) && !items.some((i) => i.variant === f.variant)).map((f) => f.variant)
  if (flags.has('--prune')) for (const variant of stale) groups.push(remove(id, variant))
  const statements = groups.flat()
  assert.ok(statements.every((s) => Buffer.byteLength(s) < 99000), '單筆 SQL 超出 D1 限制')
  writeFileSync(join(out, 'hero.sql'), statements.join('\n'))
  writeFileSync(join(out, 'summary.json'), JSON.stringify({ media: id, focalY: hero.focalY, key, original: { ...original, buffer: undefined }, width, height, summary, stale }, null, 2))
  console.table(summary.map(({ sha256, crop, ...row }) => ({ ...row, crop: crop ? `${crop.left},${crop.top} ${crop.width}×${crop.height}` : '整張', sha256: sha256.slice(0, 12) })))
  console.log('焦點', key, '｜其他 hero-*', stale.length ? stale.join(', ') + (flags.has('--prune') ? '（將刪除）' : '（保留；加 --prune 刪除）') : '無')
  console.log('輸出', out, '｜SQL', statements.length, '筆', statements.reduce((n, s) => n + Buffer.byteLength(s) + 1, 0), 'bytes')
  const migrated = remote.schema.includes('hero-')
  if (!migrated) console.warn('遠端尚未套用 cloudflare/migrations/0007_hero_images.sql，--apply 前須先套用')

  // 副本：最新一份 verified.json 與 preview.sql 雜湊相符的雲端匯出（npm run cf:backup），在副本上執行同一批 SQL 並逐檔核對
  const { DatabaseSync } = await import('node:sqlite')
  const exports = resolve(process.env.LOCALAPPDATA || homedir(), 'nantiangong', 'd1-backups')
  const latest = existsSync(exports)
    ? readdirSync(exports)
        .filter((dir) => existsSync(resolve(exports, dir, 'verified.json')))
        .sort()
        .at(-1)
    : undefined
  if (!latest) {
    assert.ok(!apply, '找不到已驗證的雲端匯出，請先執行 npm run cf:backup')
    return console.warn('找不到已驗證的雲端匯出，略過副本試跑；--apply 前請先執行 npm run cf:backup')
  }
  const dump = readFileSync(resolve(exports, latest, 'preview.sql'))
  assert.equal(sha(dump), JSON.parse(readFileSync(resolve(exports, latest, 'verified.json'), 'utf8')).sha256)
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=OFF;')
  db.exec(dump.toString('utf8'))
  db.exec('PRAGMA foreign_keys=ON;')
  if (!db.prepare("SELECT sql FROM sqlite_master WHERE name='thumbnails'").get().sql.includes('hero-')) {
    db.exec(readFileSync(resolve(root, 'cloudflare/migrations/0007_hero_images.sql'), 'utf8'))
  }
  const before = { ...db.prepare(signature).get() }
  const current = isDeepStrictEqual(before, remote.sig)
  console.log('遠端副本', latest, current ? '與遠端一致' : '與遠端不一致')
  db.exec(statements.join('\n'))
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  const parts = db.prepare('SELECT data FROM thumbnails WHERE media_id=? AND variant=? ORDER BY part')
  for (const f of db.prepare('SELECT * FROM files').iterate()) {
    const bytes = Buffer.concat(parts.all(f.media_id, f.variant).map((p) => p.data))
    assert.equal(bytes.length, f.bytes)
    assert.equal(sha(bytes), f.sha256)
  }
  for (const row of summary.filter((r) => r.status !== 'same')) {
    const file = db.prepare('SELECT sha256 FROM files WHERE media_id=? AND variant=?').get(id, row.variant)
    assert.equal(file?.sha256, row.sha256, row.variant + ' 未寫入副本')
  }
  const after = { ...db.prepare(signature).get() }
  db.close()
  console.log('副本試跑與核對通過', { before: { ...before, list: undefined }, after: { ...after, list: undefined } })

  if (!apply) return console.log('僅試跑，未寫入遠端。確認無誤後加 --apply 寫入')
  if (!statements.length) return console.log('遠端已是最新，不需寫入')
  assert.ok(migrated, '請先套用 0007 migration')
  assert.ok(current, '遠端與副本不一致，請重新執行 npm run cf:backup')
  // 寫入前再讀一次：首頁主視覺與這張照片的檔案都沒變，副本仍與遠端一致
  const again = read()
  assert.deepEqual(again.hero, hero, '首頁主視覺已變更，請重新執行')
  assert.deepEqual(again.files, remote.files, '照片檔案已變更，請重新執行')
  assert.deepEqual(again.sig, { ...before }, '遠端與副本不一致，請重新執行 npm run cf:backup')
  // 每個檔案約 25 MB，同一張衍生圖的 SQL 不拆到兩個檔案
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
  const dir = await mkdtemp(join(tmpdir(), 'ntg-hero-sql-'))
  try {
    for (const [index, batch] of batches.entries()) {
      const path = join(dir, 'hero-' + index + '.sql')
      await writeFile(path, batch.join('\n'), { mode: 0o600, flag: 'wx' })
      try {
        cli('--yes', '--file', path)
      } finally {
        await unlink(path)
      }
      console.log('已寫入', index + 1, '/', batches.length)
    }
  } finally {
    await rmdir(dir)
  }
  assert.deepEqual(query(signature)[0][0], after, '寫入後遠端與副本不一致')
  console.log('遠端寫入及核對成功，請再執行 npm run cf:backup 逐檔核對 SHA-256')
}

function remove(id, variant) {
  return [
    `DELETE FROM thumbnails WHERE media_id=${text(id)} AND variant=${text(variant)};`,
    `DELETE FROM files WHERE media_id=${text(id)} AND variant=${text(variant)};`,
  ]
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
