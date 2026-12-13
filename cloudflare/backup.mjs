import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

// 備份位於使用者目錄，避免將含聯絡資料的 SQL 放進版控或專案同步資料夾。
const root = resolve(process.env.LOCALAPPDATA || homedir(), 'nantiangong', 'd1-backups')
const dir = resolve(root, new Date().toISOString().replaceAll(':', '-'))
mkdirSync(root, { recursive: true, mode: 0o700 })
mkdirSync(dir, { mode: 0o700 })
const path = resolve(dir, 'preview.sql')
execFileSync(
  process.execPath,
  [
    resolve('node_modules/wrangler/bin/wrangler.js'),
    'd1',
    'export',
    'nantiangong-preview',
    '--remote',
    '--config',
    'cloudflare/wrangler.jsonc',
    '--output',
    path,
  ],
  {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOAD_DOT_ENV: 'false' },
  },
)
const data = readFileSync(path)
const db = new DatabaseSync(':memory:')
db.exec('PRAGMA foreign_keys=OFF;')
db.exec(data.toString('utf8'))
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
const counts = {}
for (const table of ['entries', 'revisions', 'media', 'files', 'thumbnails', 'changes']) {
  counts[table] = db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n
}
const parts = db.prepare('SELECT data FROM thumbnails WHERE media_id=? AND variant=? ORDER BY part')
for (const f of db.prepare('SELECT * FROM files').iterate()) {
  const bytes = Buffer.concat(parts.all(f.media_id, f.variant).map((p) => p.data))
  assert.equal(bytes.length, f.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), f.sha256)
}
db.close()
const sha256 = createHash('sha256').update(data).digest('hex')
writeFileSync(resolve(dir, 'verified.json'), JSON.stringify({ sha256, counts }, null, 2), { mode: 0o600 })
console.log('還原、關聯與所有縮圖核對通過', dir, counts)
