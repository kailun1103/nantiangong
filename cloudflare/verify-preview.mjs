// 部署前後都要確認目標與匿名訪客的登入保護。這裡不讀取或輸出登入憑證。
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const config = JSON.parse(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8'))
const origin = 'https://nantiangong-preview.nantiangong-tw.workers.dev'
assert.equal(config.name, 'nantiangong-preview')
assert.equal(config.vars.APP_ORIGIN, origin)
assert.equal(config.workers_dev, true)
assert.equal(config.preview_urls, false)
assert.equal(config.assets.run_worker_first, true)
assert.equal(config.assets.directory, '../apps/web/build-cloudflare/client')
assert.equal(config.route, undefined)
assert.equal(config.routes, undefined)
assert.equal(config.d1_databases.length, 1)
assert.equal(config.d1_databases[0].binding, 'DB')
assert.equal(config.d1_databases[0].database_id, '87b8a8cf-45f8-4c72-8e32-431476723b5f')

const asset = readdirSync(new URL('../apps/web/build-cloudflare/client/assets/', import.meta.url)).find((name) => name.endsWith('.js'))
assert.ok(asset, '缺少網站靜態檔案')
for (const path of ['/', '/admin', '/admin/users', '/api/v1/auth/me', '/api/v1/public/site', '/media/abc/w400', '/assets/' + asset]) {
  const response = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
  await response.body?.cancel()
  assert.equal(response.status, 302, path + ' 未導向登入頁，收到 HTTP ' + response.status)
  const location = new URL(response.headers.get('location') || origin)
  assert.equal(location.protocol, 'https:')
  assert.ok(location.hostname.endsWith('.cloudflareaccess.com'), path + ' 登入網域不符')
  assert.equal(location.pathname, '/cdn-cgi/access/login/' + new URL(origin).hostname)
  console.log('Access OK', path)
}
