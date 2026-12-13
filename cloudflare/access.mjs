import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// 只把 Cloudflare 回傳、與此 Worker 網址相符的應用程式綁到預覽站。
// 不讀取瀏覽器的登入狀態，不產生身分，不輸出 OAuth token。
const configFile = 'cloudflare/wrangler.jsonc'
const config = JSON.parse(readFileSync(configFile, 'utf8'))
const origin = config.vars.APP_ORIGIN
assert.equal(origin, 'https://nantiangong-preview.nantiangong-tw.workers.dev')
assert.equal(config.name, 'nantiangong-preview')
assert.equal(config.preview_urls, false)
assert.equal(config.assets.run_worker_first, true)
const cli = resolve('node_modules/wrangler/bin/wrangler.js')
const env = { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOAD_DOT_ENV: 'false' }
const json = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args, '--json'], { env, encoding: 'utf8' }))
const worker = new URL(origin).hostname
const { token } = json('auth', 'token')
assert.ok(token, '請先使用 Wrangler 登入')
const account = json('whoami').accounts
assert.equal(account.length, 1, '有多個帳號，請先確認預覽站的帳號')
const api = async (path, options = {}) => {
  const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account[0].id + '/' + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  })
  const result = await response.json()
  assert.ok(response.ok && result.success, 'Cloudflare 拒絕讀取 ' + path + '（' + response.status + '）')
  return result.result
}
const apps = await api('access/apps')
const app = apps.find((a) => a.domain === worker || a.destinations?.some((d) => d.uri === worker))
assert.ok(app?.aud, '請先為這個 workers.dev 網址建立 Cloudflare Access 應用程式')
const policies = await api('access/apps/' + app.id + '/policies')
const [result] = await api('d1/database/' + config.d1_databases[0].database_id + '/query', {
  method: 'POST',
  body: JSON.stringify({ sql: 'SELECT email FROM editors WHERE enabled=1' }),
})
const enabled = new Set(result.results.map((e) => e.email.toLowerCase()))
const allow = policies.filter((p) => p.decision === 'allow')
assert.ok(enabled.size && allow.length, '尚未啟用任何編輯者或允許規則')
assert.ok(
  policies.every((p) => ['allow', 'deny', 'block'].includes(p.decision)),
  '請移除繞過驗證的 Access 政策',
)
const allowed = new Set(allow.flatMap((p) => p.include.map((rule) => rule.email?.email?.toLowerCase())))
assert.deepEqual([...enabled].filter((email) => !allowed.has(email)).length, 0, 'Access 尚未加入 D1 已啟用的編輯者')
assert.ok(
  [...allowed].every((email) => email && enabled.has(email)),
  'Access 白名單和 D1 不一致，請僅允許預定測試信箱',
)
const providers = await api('access/identity_providers')
assert.ok(
  providers.some((p) => p.type === 'onetimepin' && (!app.allowed_idps?.length || app.allowed_idps.includes(p.id))),
  '請在 Access 啟用 One-time PIN',
)
const login = await fetch(origin + '/admin', { redirect: 'manual' })
assert.ok([302, 303, 307].includes(login.status), '匿名請求沒有轉往 Cloudflare Access')
const auth = new URL(login.headers.get('location'))
const team = /^([a-z0-9-]+)\.cloudflareaccess\.com$/.exec(auth.hostname)?.[1]
assert.ok(team && auth.protocol === 'https:', '無法驗證登入網域')
for (const path of ['/', '/api/v1/auth/me', '/media/abc/w400', '/favicon.svg']) {
  const response = await fetch(origin + path, { redirect: 'manual' })
  assert.ok([302, 303, 307, 401, 403].includes(response.status), '有未受保護的入口 ' + path)
}
console.log('已核對 Access、驗證方式、匿名入口和啟用的編輯者數量', enabled.size)
if (process.argv.includes('--apply')) {
  // 保留現有 Worker 的程式碼和資料。設定缺失時伺服器只回 403。
  execFileSync(process.execPath, [cli, 'secret', 'bulk', '--config', configFile], {
    env,
    input: JSON.stringify({ ACCESS_TEAM: team, ACCESS_AUD: app.aud }),
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  console.log('Access 已接到預覽站，請用允許的信箱驗證。')
}
