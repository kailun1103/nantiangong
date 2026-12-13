import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Miniflare, convertV4MiniflareOptions, Response as MFResponse } from 'miniflare'
import { generateKeyPair, exportJWK, SignJWT } from 'jose'
import { chromium } from '@playwright/test'
import { email, editor, event, eventPayload, home, sampleRows } from './fixtures.mjs'
import { insertRows } from './transfer.mjs'

const origin = 'https://preview.example.invalid'
const issuer = 'https://previewtest.cloudflareaccess.com'
const aud = 'preview-test-only'
const header = 'Cf-Access-Jwt-Assertion'

test('私人 Worker 與獨立 D1', { timeout: 150000 }, async (t) => {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'local', alg: 'RS256' }
  const sign = (email, audience = aud, expiry = '5m') =>
    new SignJWT({ email })
      .setProtectedHeader({ alg: 'RS256', kid: 'local' })
      .setIssuer(issuer)
      .setSubject(editor)
      .setAudience(audience)
      .setExpirationTime(expiry)
      .sign(privateKey)
  const token = await sign(email)
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      cf: false,
      workers: [
        {
          name: 'preview',
          modules: true,
          scriptPath: resolve('cloudflare/dist/worker.js'),
          compatibilityDate: '2026-11-01',
          compatibilityFlags: ['nodejs_compat'],
          d1Databases: ['DB'],
          bindings: { APP_ORIGIN: origin, ACCESS_TEAM: 'previewtest', ACCESS_AUD: aud },
          outboundService: async (request) => {
            assert.equal(request.url, issuer + '/cdn-cgi/access/certs')
            return MFResponse.json({ keys: [jwk] })
          },
          serviceBindings: {
            ASSETS: async (req) => {
              const path = new URL(req.url).pathname
              if (!/^\/(assets\/[\w.-]+|favicon.svg)$/.test(path)) return new MFResponse(null, { status: 404 })
              const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'image/svg+xml'
              return new MFResponse(await readFile('apps/web/build-cloudflare/client' + path), {
                headers: { 'content-type': type },
              })
            },
          },
        },
      ],
    }),
  )
  t.after(() => mf.dispose())
  const db = await mf.getD1Database('DB')
  for (const name of (await readdir('cloudflare/migrations')).sort()) {
    const sql = await readFile('cloudflare/migrations/' + name, 'utf8')
    await db.batch(
      sql
        .replace(/^--.*$/gm, '')
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s)),
    )
  }
  const send = (path, auth = token, options = {}) =>
    mf.dispatchFetch(origin + path, {
      ...options,
      headers: { ...options.headers, [header]: auth },
    })
  await db.prepare('INSERT INTO editors(id,email,name,enabled) VALUES(?,?,?,1)').bind(editor, email, '測試者').run()
  await t.test('未授權者無法讀取任一路徑', async () => {
    for (const path of ['/', '/admin', '/api/v1/auth/me', '/media/abc/w400', '/assets/demo.js']) {
      assert.equal((await send(path, '')).status, 403)
    }
    for (const jwt of ['bad', await sign('other@example.invalid'), await sign(email, 'other'), await sign(email, aud, 1)]) {
      assert.equal((await send('/', jwt)).status, 403)
    }
    const me = await send('/api/v1/auth/me')
    assert.equal(me.status, 200)
    assert.equal((await me.json()).data.role, 'ADMIN')
  })
  const fromDrill = !!process.env.CF_DRILL_URL
  const rows = fromDrill ? await (await import('./transfer.mjs')).fromDrill() : sampleRows()
  await insertRows(db, rows)
  const homeId = rows.entries.find((e) => e.kind === 'HOME').id
  const eventId = fromDrill ? rows.entries.find((e) => e.kind === 'EVENT').id : event
  const base = '/api/v1/admin/content/EVENT/' + eventId
  await t.test('網站、文章、後台與草稿預覽可在 Worker 執行', async () => {
    for (const path of [
      '/',
      '/about',
      '/events',
      '/services',
      '/appointment',
      '/admin/content/home',
      '/admin/preview/event/' + eventId,
    ]) {
      const res = await send(path)
      assert.equal(res.status, 200, path)
      assert.match(res.headers.get('cache-control'), /no-store/)
      assert.match(await res.text(), /<html/)
    }
  })
  const csrf = (await (await send('/api/v1/auth/csrf')).json()).data.token
  const headers = { origin, 'x-csrf-token': csrf, 'content-type': 'application/json' }
  const write = (path, body, method = 'PUT') => send(path, token, { method, headers, body: JSON.stringify(body) })
  const post = (path, body) => write(path, body, 'POST')
  const read = async (path, auth = token) => {
    const response = await send(path, auth)
    assert.equal(response.status, 200, path)
    return (await response.json()).data
  }
  const users = '/api/v1/admin/users'
  const logs = '/api/v1/admin/audit-logs'
  const otherId = crypto.randomUUID()
  const otherEmail = 'other-editor@example.invalid'
  const other = await sign(otherEmail)
  const profile = users + '/' + otherId
  await db
    .prepare('INSERT INTO editors(id,email,name,enabled,created,updated) VALUES(?,?,?,1,?,?)')
    .bind(otherId, otherEmail, '第二位編輯', new Date().toISOString(), new Date().toISOString())
    .run()
  await t.test('一般管理員無法自行升權、變更他人、看操作紀錄或管理圖片', async () => {
    for (const path of [users, logs, logs + '/actors', base + '/publish-check']) assert.equal((await send(path)).status, 403)
    for (const id of [editor, otherId]) assert.equal((await write(users + '/' + id, { role: 'SUPERVISOR' }, 'PATCH')).status, 403)
    assert.equal((await post('/api/v1/admin/media/' + editor + '/trash')).status, 403)
    assert.equal((await write(base + '?expectedVersion=1', undefined, 'DELETE')).status, 403)
  })
  await t.test('所有內容種類都能存檔、預覽及讀取已發布版本', async () => {
    const published = new Map(rows.published.map(([revision, id]) => [id, revision]))
    for (const entry of rows.entries) {
      const path = '/api/v1/admin/content/' + entry.kind + '/' + entry.id
      const res = await write(path + '/draft', { expectedVersion: entry.version, payload: JSON.parse(entry.draft) })
      assert.equal(res.status, 200, entry.kind + ' 存稿失敗')
      assert.equal((await send(path + '/preview')).status, 200, entry.kind + ' 預覽失敗')
      if (published.has(entry.id)) assert.equal((await send(path + '/preview?revisionId=' + published.get(entry.id))).status, 200)
    }
  })
  await t.test('縮圖全部可讀，未登入無法下載', async () => {
    for (const file of rows.files ?? []) {
      const url = '/media/' + file.media_id + '/' + file.variant
      assert.equal((await send(url, '')).status, 403)
      const result = await send(url)
      assert.equal(result.status, 200)
      const hash = await crypto.subtle.digest('SHA-256', await result.arrayBuffer())
      assert.equal(Buffer.from(hash).toString('hex'), file.sha256)
    }
  })
  await t.test('存稿衝突不會覆蓋內容或多建版本，不能跨站寫入或發布', async () => {
    const current = (await (await send(base)).json()).data
    const version = current.draftVersion
    const payload = { ...(fromDrill ? current.draft : eventPayload), title: '測試草稿沒有發布' }
    const body = { expectedVersion: version, payload, checkpoint: true }
    assert.equal(
      (
        await send(base + '/draft', token, {
          method: 'PUT',
          headers: { ...headers, origin: 'https://evil.invalid' },
          body: JSON.stringify(body),
        })
      ).status,
      403,
    )
    assert.equal((await write(base + '/publish', { expectedVersion: version }, 'POST')).status, 403)
    const count = async () => db.prepare('SELECT count(*) AS n FROM revisions WHERE entry_id=?').bind(eventId).first('n')
    const before = await count()
    assert.equal((await write(base + '/draft', body)).status, 200)
    assert.equal((await write(base + '/draft', body)).status, 409)
    assert.equal(await count(), before + 1)
    assert.equal((await (await send(base + '/preview')).json()).data.event.title, payload.title)
    assert.doesNotMatch(await (await send('/api/v1/public/events')).text(), /測試草稿沒有發布/)
    const unsafe = { ...payload, registrationLink: { label: 'x', href: 'javascript:void(0)' } }
    assert.equal((await write(base + '/draft', { ...body, payload: unsafe, expectedVersion: version + 1 })).status, 400)
  })
  await t.test('瀏覽器實際存稿、上傳縮圖並讀回', async () => {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(10000)
      page.on('pageerror', (error) => console.warn(error.message.slice(0, 130)))
      await page.route('**/*', async (route) => {
        const req = route.request()
        if (new URL(req.url()).origin !== origin) return route.abort()
        const requestHeaders = { ...req.headers(), [header]: token }
        delete requestHeaders['accept-encoding']
        const res = await mf.dispatchFetch(req.url(), {
          method: req.method(),
          headers: requestHeaders,
          body: req.postDataBuffer(),
        })
        if (res.status >= 400) console.warn(req.method(), new URL(req.url()).pathname, res.status)
        const responseHeaders = Object.fromEntries(res.headers)
        delete responseHeaders['content-encoding']
        delete responseHeaders['content-length']
        return route.fulfill({ status: res.status, headers: responseHeaders, body: Buffer.from(await res.arrayBuffer()) })
      })
      await page.goto(origin + '/admin/content/home')
      const input = page.getByRole('textbox', { name: /主標語/ }).first()
      const saved = page.waitForResponse((r) => r.url().endsWith('/draft') && r.request().method() === 'PUT')
      await input.fill('預覽站自動儲存測試')
      assert.equal((await saved).status(), 200)
      await page.reload()
      await input.waitFor()
      assert.equal(await input.inputValue(), '預覽站自動儲存測試')
      await page.goto(origin + '/admin/media')
      const upload = page.waitForResponse((r) => r.url().endsWith('/admin/media') && r.request().method() === 'POST')
      const buffer = await page.screenshot()
      await page.locator('input[type=file]').first().setInputFiles({ name: 'upload.png', mimeType: 'image/png', buffer })
      const result = await upload
      assert.equal(result.status(), 200)
      const image = (await result.json()).data.media
      assert.equal(image.width, 960)
      assert.equal(image.variants.length, 2)
      assert.equal((await send(image.previewUrl, '')).status, 403)
      const file = await send(image.previewUrl)
      assert.equal(file.status, 200)
      assert.equal((await file.arrayBuffer()).byteLength, image.bytes)
      assert.equal((await send('/api/v1/admin/media/' + image.id + '/original')).status, 404)
      const item = (await (await send(base)).json()).data
      const payload = { ...item.draft, cover: { mediaId: image.id, alt: '測試圖片', focalX: 0.5, focalY: 0.5, zoom: 1 } }
      assert.equal((await write(base + '/draft', { expectedVersion: item.draftVersion, payload })).status, 200)
      assert.equal((await (await send(base + '/preview')).json()).data.event.cover.mediaId, image.id)
      assert.equal((await send('/admin/preview/home/' + (homeId || home))).status, 200)
      await db.prepare("UPDATE editors SET role='SUPERVISOR',updated=? WHERE id=?").bind(new Date().toISOString(), editor).run()
      await page.goto(origin + '/admin/content/home')
      await page.getByRole('button', { name: '發布', exact: true }).first().waitFor()
      await page.getByRole('link', { name: '管理員帳號', exact: true }).first().click()
      await page.getByText(otherEmail, { exact: true }).first().waitFor()
      const change = page.getByRole('button', { name: /變更角色/ }).filter({ visible: true })
      assert.equal(await change.count(), 2)
      await page.locator('button:enabled').filter({ hasText: '變更角色' }).first().click()
      await page.locator('dialog select[name=role]').selectOption('SUPERVISOR')
      const updated = page.waitForResponse((r) => r.url().endsWith(profile) && r.request().method() === 'PATCH')
      await page.getByRole('button', { name: '儲存', exact: true }).click()
      assert.equal((await updated).status(), 200)
      await page.goto(origin + '/admin/audit')
      await page.getByText('變更角色', { exact: true }).first().waitFor()
      const asset = '/api/v1/admin/media/' + image.id
      assert.equal((await post(asset + '/trash')).status, 409)
      const edited = await read(base)
      assert.equal((await write(base + '/draft', { expectedVersion: edited.draftVersion, payload: item.draft })).status, 200)
      assert.equal((await write(asset, undefined, 'DELETE')).status, 409)
      assert.equal((await post(asset + '/trash')).status, 200)
      assert.equal((await post(asset + '/restore')).status, 200)
      assert.equal((await post(asset + '/trash')).status, 200)
      assert.equal((await write(asset, undefined, 'DELETE')).status, 204)
      assert.equal((await send(image.previewUrl)).status, 404)
    } finally {
      await browser.close()
    }
  })
  await t.test('兩位主管都能管理帳號，無法停用或降權自己，停用與降權立即生效', async () => {
    for (const auth of [token, other]) {
      assert.equal((await read('/api/v1/auth/me', auth)).role, 'SUPERVISOR')
      const list = await read(users + '?role=SUPERVISOR', auth)
      assert.equal(list.length, 2)
      const activity = await read(logs + '?category=account&actorId=' + editor, auth)
      assert.equal(activity[0].action, 'admin_user.role_changed')
      assert.deepEqual(activity[0].changes.role, { from: 'ADMIN', to: 'SUPERVISOR' })
    }
    const self = users + '/' + editor
    for (const patch of [{ role: 'ADMIN' }, { status: 'DISABLED' }, { role: 'SUPERVISOR', email: otherEmail }])
      assert.equal((await write(self, patch, 'PATCH')).status, 400)
    assert.equal((await write(profile, { role: 'ADMIN' }, 'PATCH')).status, 200)
    assert.equal((await send(users, other)).status, 403)
    assert.equal((await write(profile, { status: 'DISABLED' }, 'PATCH')).status, 200)
    assert.equal((await send('/api/v1/auth/me', other)).status, 403)
    assert.equal((await write(profile, { status: 'ACTIVE' }, 'PATCH')).status, 200)
    assert.equal((await write(profile, { role: 'SUPERVISOR' }, 'PATCH')).status, 200)
    assert.equal((await read('/api/v1/auth/me', other)).role, 'SUPERVISOR')
  })
  await t.test('發布檢查、版本衝突、排序隔離、還原、下架、封存、刪除限制', async () => {
    const endpoint = '/api/v1/admin/content/EVENT'
    const created = await post(endpoint, { payload: eventPayload })
    assert.equal(created.status, 200)
    const { id } = (await created.json()).data
    const path = endpoint + '/' + id
    const act = (action, expectedVersion, extra = {}) => post(path + '/' + action, { expectedVersion, ...extra })
    assert.equal((await read(path + '/publish-check')).ok, false)
    assert.equal((await act('publish', 1)).status, 409)
    const payload = {
      ...eventPayload,
      title: '僅限私人站的活動',
      location: '測試',
      summary: '測試',
      description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '測試' }] }] },
    }
    assert.equal((await write(path + '/draft', { expectedVersion: 1, payload })).status, 200)
    assert.equal((await read(path + '/publish-check')).ok, true)
    assert.equal((await act('submit', 2)).status, 200)
    const attempts = await Promise.all([act('publish', 3), act('publish', 3)])
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409])
    assert.equal((await read(path + '/revisions')).length, 2)
    const current = await read(path)
    assert.equal(current.review, null)
    assert.equal(current.published.payload.title, payload.title)
    assert.equal((await (await act('publish', 4)).json()).data.status, 'UNCHANGED')
    assert.equal((await write(path + '/draft', { expectedVersion: 4, payload: { ...payload, title: '尚未發布' } })).status, 200)
    const reorder = await post(endpoint + '/publish-order', { items: [{ id, expectedVersion: 5 }] })
    assert.equal(reorder.status, 200)
    const ordered = await read(path)
    assert.equal(ordered.published.payload.sortOrder, 10)
    assert.equal(ordered.published.payload.title, payload.title)
    assert.equal(ordered.draft.title, '尚未發布')
    assert.equal((await act('restore', 6, { revisionId: current.published.revisionId })).status, 200)
    assert.equal((await read(path)).draft.title, payload.title)
    assert.deepEqual((await read(path + '/impact')).publicReferences, [])
    assert.equal((await act('unpublish', 7, { reason: '測試' })).status, 200)
    assert.equal((await read(path)).published, null)
    assert.equal((await act('archive', 8)).status, 200)
    assert.equal((await act('unarchive', 9)).status, 200)
    assert.equal((await write(path + '?expectedVersion=10', undefined, 'DELETE')).status, 409)
    const copy = (await (await post(path + '/duplicate')).json()).data
    assert.equal((await post(endpoint + '/' + copy.id + '/submit', { expectedVersion: 1 })).status, 200)
    assert.equal((await write(endpoint + '/' + copy.id + '?expectedVersion=2', undefined, 'DELETE')).status, 204)
    const homepage = '/api/v1/admin/content/HOME/' + homeId
    const { draftVersion } = await read(homepage)
    assert.equal((await post(homepage + '/archive', { expectedVersion: draftVersion })).status, 409)
  })
  await db.prepare('UPDATE editors SET enabled=0 WHERE id=?').bind(editor).run()
  assert.equal((await send('/api/v1/auth/me')).status, 403)
})
