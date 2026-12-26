import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { Miniflare, convertV4MiniflareOptions, Response as MFResponse } from 'miniflare'
import { generateKeyPair, exportJWK, SignJWT } from 'jose'
import { chromium } from '@playwright/test'
import { email, editor, event, eventPayload, home, sampleRows, serviceId as fixtureServiceId } from './fixtures.mjs'
import { insertRows } from './transfer.mjs'

const origin = 'https://preview.example.invalid'
const issuer = 'https://previewtest.cloudflareaccess.com'
const aud = 'preview-test-only'
const header = 'Cf-Access-Jwt-Assertion'
const sha = (buf) => createHash('sha256').update(buf).digest('hex')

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
              const type = path.endsWith('.avif') ? 'image/avif' : path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'image/svg+xml'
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
        // 依行尾的分號切開；觸發器內的分號不在行尾
        .split(/;\s*$/m)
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
  // 瀏覽器的每個請求都轉給 Miniflare，並附上 Access 簽章
  async function openPage(browser) {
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
    return page
  }
  await t.test('瀏覽器實際存稿、上傳縮圖並讀回', async () => {
    const browser = await chromium.launch()
    try {
      const page = await openPage(browser)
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
      // 截圖為 1280×720：四種尺寸都不放大，寬高記錄最大一張
      assert.deepEqual(
        image.variants.map((v) => [v.variant, v.width, v.height]),
        [
          ['w400', 400, 225],
          ['w960', 960, 540],
          ['w1600', 1280, 720],
          ['w2400', 1280, 720],
        ],
      )
      assert.deepEqual([image.width, image.height], [1280, 720])
      assert.ok(image.previewUrl.endsWith('/w960'))
      assert.equal((await send(image.previewUrl, '')).status, 403)
      const file = await send(image.previewUrl)
      assert.equal(file.status, 200)
      assert.equal((await file.arrayBuffer()).byteLength, image.bytes)
      for (const variant of image.variants) {
        const res = await send(variant.url)
        assert.equal(res.status, 200)
        assert.equal((await res.arrayBuffer()).byteLength, variant.bytes)
      }
      // 尚未補上大圖的照片，大圖網址改送 960 的版本
      await db.batch([
        db.prepare("DELETE FROM thumbnails WHERE media_id=? AND variant='w2400'").bind(image.id),
        db.prepare("DELETE FROM files WHERE media_id=? AND variant='w2400'").bind(image.id),
      ])
      const fallback = await send('/media/' + image.id + '/w2400')
      assert.equal(fallback.status, 200)
      assert.equal((await fallback.arrayBuffer()).byteLength, image.bytes)
      assert.equal((await send('/media/' + image.id + '/w400')).status, 200)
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
      // 後台只有一種身分：只有舊的一般管理員那一列有「改為管理員」，自己那一列沒有
      const promote = page.getByRole('button', { name: /^改為管理員/ }).filter({ visible: true })
      assert.equal(await promote.count(), 1)
      await page.getByRole('button', { name: '改為管理員 ' + otherEmail }).filter({ visible: true }).click()
      const updated = page.waitForResponse((r) => r.url().endsWith(profile) && r.request().method() === 'PATCH')
      await page.locator('dialog[open] button[type="submit"]').click()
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
  // 此時測試帳號已是管理員（SUPERVISOR），可以檢查與發布
  await t.test('頂端列配色：舊資料維持米白；自訂底色可存檔、預覽、發布；格式不對不能存，沒選底色不能發布', async () => {
    const theme = async () => (await read('/api/v1/public/site')).headerTheme
    // 測試資料的網站資訊是加入配色前的格式（沒有 headerTheme）
    assert.deepEqual(await theme(), { preset: 'PAPER', customColor: null })
    const settings = rows.entries.find((e) => e.kind === 'SITE_SETTINGS')
    const path = '/api/v1/admin/content/SITE_SETTINGS/' + settings.id
    let { draftVersion: version, draft } = await read(path)
    // 補上發布必填的聯絡資訊，只留配色可能不合格
    draft = {
      ...draft,
      phoneDisplay: '02-1234-5678',
      phoneTel: '+886212345678',
      lineUrl: 'https://lin.ee/test',
      address: { line1: '台北市測試區', line2: '測試路1號', floor: '' },
      mapQuery: '台北市測試區測試路1號',
      seo: { ...draft.seo, description: '測試' },
    }
    const save = async (headerTheme) => {
      const res = await write(path + '/draft', { expectedVersion: version, payload: { ...draft, headerTheme } })
      if (res.status === 200) version += 1
      return res.status
    }
    for (const customColor of ['#3A5F8F', 'red']) assert.equal(await save({ preset: 'CUSTOM', customColor }), 400, customColor)
    assert.equal(await save({ preset: 'GOLD', customColor: '' }), 400)
    assert.equal(await save({ preset: 'CUSTOM', customColor: '' }), 200)
    assert.ok((await read(path + '/publish-check')).issues.some((i) => i.path === 'headerTheme.customColor'))
    assert.equal(await save({ preset: 'CUSTOM', customColor: '#1f4d3a' }), 200)
    assert.deepEqual((await read(path + '/preview')).site.headerTheme, { preset: 'CUSTOM', customColor: '#1f4d3a' })
    // 只存草稿，官網還是原本的樣子
    assert.deepEqual(await theme(), { preset: 'PAPER', customColor: null })
    assert.equal((await post(path + '/publish', { expectedVersion: version })).status, 200)
    assert.deepEqual(await theme(), { preset: 'CUSTOM', customColor: '#1f4d3a' })

    // 服務項目頁橫幅：加入前的資料沒有這個欄位；存檔、發布後官網的服務項目頁更新
    const banner = async () => (await read('/api/v1/public/site')).servicesBanner
    assert.deepEqual(await banner(), { image: null, text: null })
    draft = { ...draft, headerTheme: { preset: 'CUSTOM', customColor: '#1f4d3a' } }
    version = (await read(path)).draftVersion
    const saveBanner = async (servicesBanner) => {
      const res = await write(path + '/draft', { expectedVersion: version, payload: { ...draft, servicesBanner } })
      if (res.status === 200) version += 1
      return res.status
    }
    assert.equal(await saveBanner({ image: null, text: '字'.repeat(201) }), 400)
    assert.equal(await saveBanner({ image: { mediaId: crypto.randomUUID(), alt: '', focalX: 0.5, focalY: 0.5, zoom: 1 }, text: '' }), 400)
    assert.equal(await saveBanner({ image: null, text: '橫幅說明測試' }), 200)
    assert.deepEqual(await banner(), { image: null, text: null })
    version = (await read(path)).draftVersion
    assert.equal((await post(path + '/publish', { expectedVersion: version })).status, 200)
    assert.deepEqual(await banner(), { image: null, text: '橫幅說明測試' })
    assert.match(await (await send('/services')).text(), /橫幅說明測試/)
  })
  await t.test('首頁主視覺高解析版：讀取、缺少時 404、公開資料與草稿預覽、永久刪除一併清除', async () => {
    // 與預覽站實際首頁照片相同的 1599×2400 直式照片；一般衍生圖只存 w960，其餘只列在照片資訊
    // 照片編號與隨網站部署的靜態檔（AVIF、模糊預覽）相同
    const manifest = JSON.parse(await readFile('cloudflare/hero-static/manifest.json', 'utf8'))
    const id = manifest.mediaId
    const focal = Number(manifest.focalKey) / 1000
    const now = new Date().toISOString()
    const variants = [
      ['w400', 266, 400],
      ['w960', 639, 960],
      ['w1600', 1066, 1600],
      ['w2400', 1599, 2400],
    ].map(([variant, width, height]) => ({ variant, width, height, bytes: 1000, url: '/media/' + id + '/' + variant }))
    const detail = {
      id,
      width: 1599,
      height: 2400,
      originalFilename: 'hero-test.jpg',
      title: '主視覺測試',
      mime: 'image/webp',
      bytes: 1000,
      sha256: sha(Buffer.from(id)),
      tags: [],
      category: '未分類',
      defaultAlt: '',
      focalX: 0.5,
      focalY: 0.5,
      source: 'IMPORT',
      createdBy: null,
      updatedBy: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
      trashedAt: null,
      usageCount: 0,
      status: 'READY',
      canRetry: false,
      processingError: null,
      variants,
      thumbnailUrl: variants[0].url,
      previewUrl: variants[1].url,
    }
    await db.prepare('INSERT INTO media(id,sha256,detail,version,created) VALUES(?,?,?,1,?)').bind(id, detail.sha256, JSON.stringify(detail), now).run()
    // 與 hero-images.mjs 相同：files 一列，資料每 45000 bytes 一段
    const store = async (variant, buffer) => {
      const statements = [
        db
          .prepare('INSERT INTO files(media_id,variant,object_key,mime,bytes,sha256) VALUES(?,?,?,?,?,?)')
          .bind(id, variant, 'variants/test/' + id + '/' + variant + '.webp', 'image/webp', buffer.length, sha(buffer)),
      ]
      for (let offset = 0; offset < buffer.length; offset += 45000) {
        statements.push(
          db
            .prepare('INSERT INTO thumbnails(media_id,variant,part,data) VALUES(?,?,?,?)')
            .bind(id, variant, offset / 45000, new Uint8Array(buffer.subarray(offset, offset + 45000))),
        )
      }
      await db.batch(statements)
      return buffer
    }
    await store('w960', randomBytes(1000))
    const band = await store('hero-0380-1920', randomBytes(100000))
    for (const variant of ['hero-0380-2880', 'hero-full-2400', 'hero-0500-1920']) await store(variant, randomBytes(2000))
    const media = '/media/' + id + '/'

    // 讀取：與其他尺寸相同的標頭；缺少或名稱不合規則時 404，不改送其他尺寸
    const res = await send(media + 'hero-0380-1920')
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'image/webp')
    assert.equal(res.headers.get('content-length'), String(band.length))
    assert.equal(res.headers.get('etag'), '"' + sha(band) + '"')
    assert.equal(sha(Buffer.from(await res.arrayBuffer())), sha(band))
    // 瀏覽器可留著圖片，但每次先回來確認權限；內容沒變時回 304、不重傳
    assert.equal(res.headers.get('cache-control'), 'private, no-cache')
    for (const tag of ['"' + sha(band) + '"', 'W/"' + sha(band) + '"', '"x", "' + sha(band) + '"']) {
      const same = await send(media + 'hero-0380-1920', token, { headers: { 'if-none-match': tag } })
      assert.equal(same.status, 304)
      assert.equal(same.headers.get('cache-control'), 'private, no-cache')
      assert.equal((await same.arrayBuffer()).byteLength, 0)
    }
    assert.equal((await send(media + 'hero-0380-1920', token, { headers: { 'if-none-match': '"x"' } })).status, 200)
    assert.equal((await send(media + 'hero-0380-1920', '', { headers: { 'if-none-match': '"' + sha(band) + '"' } })).status, 403)
    const head = await send(media + 'hero-0380-1920', token, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('content-length'), String(band.length))
    assert.equal((await send(media + 'hero-0380-1920', '')).status, 403)
    for (const variant of ['hero-0380-3840', 'hero-full-1920', 'hero-0380-19', 'hero-abc-1920', 'hero-0380-1920-x', 'hero-'])
      assert.equal((await send(media + variant)).status, 404, variant)

    // 公開資料：首頁主視覺列出 hero-full 與焦點相同的橫幅；其他位置的同一張照片不受影響
    const names = (list) => list.map((s) => [s.url.slice(media.length), s.width])
    const normal = [
      ['w400', 266],
      ['w960', 639],
      ['w1600', 1066],
      ['w2400', 1599],
    ]
    const homeRow = await db.prepare('SELECT published_id,draft FROM entries WHERE id=?').bind(homeId).first()
    const published = await db.prepare('SELECT payload FROM revisions WHERE id=?').bind(homeRow.published_id).first('payload')
    const image = (focalY) => ({ mediaId: id, alt: '主視覺測試', focalX: 0.5, focalY, zoom: 1 })
    await db
      .prepare('UPDATE revisions SET payload=? WHERE id=?')
      .bind(JSON.stringify({ ...JSON.parse(published), heroImage: image(0.38), interiorImage: image(0.38) }), homeRow.published_id)
      .run()
    let site = (await read('/api/v1/public/site')).home
    assert.deepEqual(names(site.heroImage.srcSet), [...normal, ['hero-full-2400', 2400]])
    assert.deepEqual(names(site.heroImage.wideSrcSet), [
      ['hero-0380-1920', 1920],
      ['hero-0380-2880', 2880],
    ])
    assert.deepEqual([site.heroImage.src, site.heroImage.width, site.heroImage.height], [media + 'w1600', 1599, 2400])
    assert.deepEqual(names(site.interiorImage.srcSet), normal)
    assert.equal(site.interiorImage.wideSrcSet, undefined)

    // 靜態檔：未登入 403；檔名含內容雜湊，瀏覽器可長期保存
    assert.equal(site.heroImage.placeholder, manifest.placeholder)
    assert.equal(site.interiorImage.placeholder, undefined)
    for (const file of manifest.files) {
      const path = '/assets/' + file.name
      assert.equal((await send(path, '')).status, 403)
      const res = await send(path)
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('cache-control'), 'private, max-age=31536000, immutable')
      assert.ok(file.name.includes('.' + sha(Buffer.from(await res.arrayBuffer())).slice(0, 12) + '.'))
    }
    assert.match((await send('/assets/hero-0380-2880.000000000000.avif')).headers.get('cache-control'), /no-store/)

    // 實際用瀏覽器打開：一般電腦螢幕只下載 2880 的 AVIF，不會另外下載 WebP
    if (focal === 0.38) {
      const browser = await chromium.launch()
      try {
        const page = await openPage(browser)
        await page.setViewportSize({ width: 1920, height: 1080 })
        const loaded = []
        page.on('request', (r) => /hero-|\/media\//.test(r.url()) && loaded.push(new URL(r.url()).pathname))
        await page.goto(origin + '/')
        const img = page.locator('.hero-image img')
        await page.waitForFunction(() => document.querySelector('.hero-image img')?.naturalWidth > 0)
        const wanted = '/assets/' + manifest.files[0].name
        assert.equal(await img.evaluate((el) => new URL(el.currentSrc).pathname), wanted)
        assert.equal(await page.locator('[data-placeholder]').count(), 1)
        assert.deepEqual([...new Set(loaded.filter((path) => /hero-/.test(path)))], [wanted])
      } finally {
        await browser.close()
      }
    }

    // 草稿預覽用同一份照片資訊：焦點相同時列出該焦點的橫幅，沒有時只有整張圖
    const preview = async (focalY) => {
      await db
        .prepare('UPDATE entries SET draft=? WHERE id=?')
        .bind(JSON.stringify({ ...JSON.parse(homeRow.draft), heroImage: image(focalY) }), homeId)
        .run()
      return (await read('/api/v1/admin/content/HOME/' + homeId + '/preview')).site.home.heroImage
    }
    const moved = await preview(0.5)
    assert.deepEqual(names(moved.wideSrcSet), [['hero-0500-1920', 1920]])
    // 焦點改了、靜態檔還沒重做：不用舊裁切的 AVIF
    assert.ok(!('wideAvifSrcSet' in moved))
    const other = await preview(0.6)
    assert.equal(other.wideSrcSet, undefined)
    assert.deepEqual(names(other.srcSet), [...normal, ['hero-full-2400', 2400]])

    // 還沒有 hero-* 時，主視覺與一般圖片相同
    await db.batch([
      db.prepare("DELETE FROM thumbnails WHERE media_id=? AND variant GLOB 'hero-*'").bind(id),
      db.prepare("DELETE FROM files WHERE media_id=? AND variant GLOB 'hero-*'").bind(id),
    ])
    site = (await read('/api/v1/public/site')).home
    assert.deepEqual(names(site.heroImage.srcSet), normal)
    assert.ok(!('wideSrcSet' in site.heroImage))
    assert.ok(!('wideSrcSet' in (await preview(0.38))))
    assert.equal((await send(media + 'hero-0380-1920')).status, 404)

    // 回收桶保留所有檔案（還原後不必重新產生）；永久刪除時連同 hero-* 一起清除
    await store('hero-0380-1920', band)
    await store('hero-full-2400', randomBytes(2000))
    await db.prepare('UPDATE revisions SET payload=? WHERE id=?').bind(published, homeRow.published_id).run()
    await db.prepare('UPDATE entries SET draft=? WHERE id=?').bind(homeRow.draft, homeId).run()
    const count = async () =>
      db.prepare('SELECT (SELECT COUNT(*) FROM files WHERE media_id=?1)+(SELECT COUNT(*) FROM thumbnails WHERE media_id=?1) AS n').bind(id).first('n')
    const asset = '/api/v1/admin/media/' + id
    assert.equal((await post(asset + '/trash')).status, 200)
    // files：w960、兩張 hero；thumbnails：1 + 3 + 1 段
    assert.equal(await count(), 3 + 5)
    assert.equal((await send(media + 'hero-0380-1920')).status, 200)
    assert.equal((await write(asset, undefined, 'DELETE')).status, 204)
    assert.equal(await count(), 0)
    assert.equal((await send(media + 'hero-0380-1920')).status, 404)
    assert.equal((await send(media + 'w960')).status, 404)
  })
  await t.test('預約個資：管理員提前刪除、滿三年由排程清除，操作紀錄也不留原因', async () => {
    const insert = async (status, endsAt) => {
      const [id, slot] = [crypto.randomUUID(), crypto.randomUUID()]
      const startsAt = new Date(Date.parse(endsAt) - 3600e3).toISOString()
      await db.batch([
        db.prepare('INSERT INTO slots(id,starts_at,ends_at,capacity,is_open,created,updated) VALUES(?,?,?,1,1,?,?)').bind(slot, startsAt, endsAt, startsAt, startsAt),
        db
          .prepare(
            `INSERT INTO appointments(id,reference,service_id,slot_id,end_slot_id,participant_name,phone,line_id,note,internal_note,status,service_code,
            service_name,snapshot_starts_at,snapshot_ends_at,idempotency_key,request_hash,receipt,created,updated)
            VALUES(?,?,?,?,?,'私密姓名','0987654321','私密LINE','私密備註','私密內部',?,'X','服務',?,?,?,'私密雜湊','{}',?,?)`,
          )
          .bind(id, id, fixtureServiceId, slot, slot, status, startsAt, endsAt, crypto.randomUUID(), startsAt, startsAt),
        db.prepare("INSERT INTO appointment_logs(appointment_id,action,reason,created) VALUES(?,'STATUS_CHANGED','私密原因',?)").bind(id, startsAt),
        db
          .prepare("INSERT INTO changes(actor,action,target,created,details) VALUES(?,'appointment.status_changed',?,?,?)")
          .bind(editor, id, startsAt, JSON.stringify({ status: { from: 'PENDING', to: status }, reason: '私密原因' })),
      ])
      return id
    }
    const stored = async (id) =>
      JSON.stringify([
        await db.prepare('SELECT * FROM appointments WHERE id=?').bind(id).first(),
        (await db.prepare('SELECT * FROM appointment_logs WHERE appointment_id=?').bind(id).all()).results,
        (await db.prepare('SELECT * FROM changes WHERE target=?').bind(id).all()).results,
      ])
    const erase = (id, expectedVersion, auth = token) =>
      send('/api/v1/admin/appointments/' + id + '/erase', auth, { method: 'PATCH', headers, body: JSON.stringify({ expectedVersion }) })
    const ago = (years, days = 0) => {
      const date = new Date(Date.now() - days * 86400e3)
      date.setUTCFullYear(date.getUTCFullYear() - years)
      return date.toISOString()
    }

    const pending = await insert('PENDING', ago(1, 1))
    const cancelled = await insert('CANCELLED', ago(1, 2))
    const expired = await insert('CONFIRMED', ago(3, 2))
    const almost = await insert('COMPLETED', ago(3, -2))
    assert.equal((await erase(pending, 1)).status, 409)
    assert.equal((await erase(cancelled, 9)).status, 409)
    const response = await erase(cancelled, 1)
    assert.equal(response.status, 200)
    const { data } = await response.json()
    assert.ok(data.erasedAt)
    assert.deepEqual(data.allowedStatuses, [])
    assert.doesNotMatch(await stored(cancelled), /私密|0987654321/)
    assert.equal((await erase(cancelled, 2)).status, 409)

    const worker = await mf.getWorker()
    assert.equal((await worker.scheduled({ cron: '0 19 * * *' })).outcome, 'ok')
    assert.doesNotMatch(await stored(expired), /私密|0987654321/)
    assert.match(await stored(expired), /DATA_ERASED/)
    for (const id of [pending, almost]) assert.match(await stored(id), /私密姓名/)
    const audit = await read(logs + '?category=appointment&pageSize=100')
    assert.ok(audit.some((l) => l.action === 'appointment.data_erased' && l.resourceId === expired && l.actor === null))

    const ids = JSON.stringify([pending, cancelled, expired, almost])
    const mine = 'IN (SELECT value FROM json_each(?))'
    const slots = (await db.prepare('SELECT slot_id FROM appointments WHERE id ' + mine).bind(ids).all()).results.map((r) => r.slot_id)
    await db.batch([
      db.prepare('DELETE FROM appointment_logs WHERE appointment_id ' + mine).bind(ids),
      db.prepare('DELETE FROM changes WHERE target ' + mine).bind(ids),
      db.prepare('DELETE FROM appointments WHERE id ' + mine).bind(ids),
      db.prepare('DELETE FROM slots WHERE id ' + mine).bind(JSON.stringify(slots)),
    ])
  })
  await t.test('隱私權告知與網站字型都由本站提供，不連到 Google Fonts', async () => {
    const html = await (await send('/privacy')).text()
    assert.match(html, /自預約日期起保存三年/)
    assert.doesNotMatch(html, /待宮方確認|fonts\.googleapis|fonts\.gstatic/)
    const css = await (await send(/href="(\/assets\/fonts-[\w-]+\.css)"/.exec(html)[1])).text()
    const font = await send(/url\((\/assets\/[\w-]+\.woff2)\)/.exec(css)[1])
    assert.equal(font.status, 200)
    assert.match(font.headers.get('cache-control'), /immutable/)
  })
  await t.test('預約：服務設定、時段、名額、重送保護、狀態、改期、複製、匯出與權限', async (st) => {
    const serviceEntry = rows.entries.find((e) => e.kind === 'SERVICE' && e.booking && rows.published.some(([, id]) => id === e.id))
    if (!serviceEntry) return st.skip('沒有已發布的服務可供測試')
    const serviceId = fromDrill ? JSON.parse(serviceEntry.booking).serviceId : fixtureServiceId
    const patch = (path, body) => write(path, body, 'PATCH')
    const json = async (response, status = 200) => {
      const text = await response.text()
      assert.equal(response.status, status, text.slice(0, 300))
      return JSON.parse(text)
    }
    // 台北日期（固定 UTC+8），預設窗口為明天起 30 天
    const taipeiDate = (days) => new Date(Date.now() + 8 * 3600e3 + days * 86400e3).toISOString().slice(0, 10)
    const date = taipeiDate(3)

    // 服務預約設定：版本衝突、開啟後官網顯示可預約
    const bs = '/api/v1/admin/booking-services/' + serviceId
    let service = await read(bs)
    assert.equal(service.bookable, false)
    assert.equal((await patch(bs, { expectedVersion: service.version })).status, 400)
    service = (await json(await patch(bs, { expectedVersion: service.version, bookingEnabled: true, allowMultiSlot: true }))).data
    assert.equal(service.bookable, true)
    assert.equal((await patch(bs, { expectedVersion: 1, bookingEnabled: false })).status, 409)
    const listed = (await read('/api/v1/public/services')).find((s) => s.booking.serviceId === serviceId)
    assert.equal(listed.booking.enabled, true)
    assert.equal(listed.booking.allowMultiSlot, true)

    // 時段：建立、不得重疊、公開列表只顯示接受此服務的時段
    const slotApi = '/api/v1/admin/slots'
    const makeSlot = async (startTime, endTime, capacity = 1, day = date) =>
      (await json(await post(slotApi, { date: day, startTime, endTime, capacity, serviceIds: [serviceId] }))).data
    const slotA = await makeSlot('10:00', '11:00')
    const slotB = await makeSlot('11:00', '12:00', 2)
    const slotC = await makeSlot('12:00', '13:00')
    const slotD = await makeSlot('14:00', '15:00')
    const overlap = await post(slotApi, { date, startTime: '10:30', endTime: '11:30', serviceIds: [serviceId] })
    assert.equal((await json(overlap, 409)).error.code, 'SLOT_OVERLAP')
    assert.equal((await post(slotApi, { date: taipeiDate(-1), startTime: '10:00', endTime: '11:00', serviceIds: [serviceId] })).status, 400)
    const open = await read('/api/v1/slots?serviceId=' + serviceId)
    assert.deepEqual(open.slots.map((s) => s.status), ['AVAILABLE', 'AVAILABLE', 'AVAILABLE', 'AVAILABLE'])
    assert.equal(open.slots[0].startTime, '10:00')

    // 申請：兩人同時搶最後一個名額只有一人成功
    const book = (slotId, key = crypto.randomUUID(), extra = {}) =>
      send('/api/v1/appointments', token, {
        method: 'POST',
        headers: { ...headers, 'idempotency-key': key },
        body: JSON.stringify({ serviceId, slotId, participantName: '測試申請人', phone: '0912-345-678', ...extra }),
      })
    const race = await Promise.all([book(slotA.id), book(slotA.id)])
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409])
    const loser = race.find((r) => r.status === 409)
    assert.equal((await loser.json()).error.code, 'SLOT_FULL')
    const winner = (await race.find((r) => r.status === 201).json()).data
    assert.match(winner.reference, /^NT\d{6}-[2-9A-HJKMNP-Z]{5}$/)
    assert.equal(winner.status, 'PENDING')
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM holds WHERE slot_id=?').bind(slotA.id).first('n'), 1)

    // 重送保護：同一把 key 相同內容回同一張回執，內容不同回 409；缺 key 回 400
    const key = crypto.randomUUID()
    const once = (await json(await book(slotD.id, key), 201)).data
    const again = (await json(await book(slotD.id, key), 201)).data
    assert.deepEqual(again, once)
    assert.equal((await json(await book(slotD.id, key, { note: '不同內容' }), 409)).error.code, 'IDEMPOTENCY_CONFLICT')
    assert.equal((await book(slotB.id, 'not-a-uuid')).status, 400)
    assert.equal((await json(await book(slotB.id, undefined, { phone: '123' }), 400)).error.fieldErrors.phone.length, 1)

    // 連續兩個時段：B（名額 2）＋C（名額 1）；C 額滿後再從 B 起約兩格會失敗
    const multi = (await json(await book(slotB.id, undefined, { slotCount: 2, participantName: '連續時段' }), 201)).data
    assert.equal(multi.startTime, '11:00')
    assert.equal(multi.endTime, '13:00')
    assert.equal((await json(await book(slotB.id, undefined, { slotCount: 2 }), 409)).error.code, 'SLOT_FULL')
    assert.equal((await json(await book(slotC.id, undefined, { slotCount: 3 }), 409)).error.code, 'SLOT_CLOSED')
    const after = await read('/api/v1/slots?serviceId=' + serviceId)
    assert.deepEqual(after.slots.map((s) => [s.status, s.remaining]), [['FULL', 0], ['AVAILABLE', 1], ['FULL', 0], ['FULL', 0]])

    // 後台列表、搜尋（電話以數字比對）、詳細與時間軸
    const appointments = '/api/v1/admin/appointments'
    const page = await json(await send(appointments + '?from=' + date + '&to=' + date))
    assert.equal(page.meta.total, 3)
    assert.equal((await json(await send(appointments + '?q=345678'))).meta.total, 3)
    assert.equal((await json(await send(appointments + '?q=' + encodeURIComponent('連續')))).meta.total, 1)
    assert.equal((await send(appointments + '?status=WRONG')).status, 400)
    const multiRow = page.data.find((a) => a.reference === multi.reference)
    assert.equal(multiRow.slotCount, 2)
    assert.equal(multiRow.endSlot.id, slotC.id)
    const first = page.data.find((a) => a.reference === winner.reference)
    let detail = await read(appointments + '/' + first.id)
    assert.deepEqual(detail.allowedStatuses, ['CONFIRMED', 'REJECTED', 'CANCELLED'])
    assert.equal(detail.phone, '0912345678')

    // 狀態：取消需原因、版本衝突、終態不能再變
    const status = (id, body) => patch(appointments + '/' + id + '/status', body)
    assert.equal((await status(first.id, { expectedVersion: detail.version, status: 'CANCELLED' })).status, 400)
    detail = (await json(await status(first.id, { expectedVersion: detail.version, status: 'CONFIRMED' }))).data
    assert.equal(detail.status, 'CONFIRMED')
    assert.deepEqual(detail.allowedStatuses, ['CANCELLED'])
    assert.equal((await status(first.id, { expectedVersion: 1, status: 'CANCELLED', reason: '測試' })).status, 409)

    // 改期：移到額滿的時段失敗且原預約不變；移到 B 成功並回到待確認，A 釋出名額
    const move = (id, body) => patch(appointments + '/' + id + '/reschedule', body)
    const full = await move(first.id, { expectedVersion: detail.version, serviceId, slotId: slotC.id, reason: '測試' })
    assert.equal((await json(full, 409)).error.code, 'SLOT_FULL')
    assert.equal((await read(appointments + '/' + first.id)).slot.id, slotA.id)
    detail = (await json(await move(first.id, { expectedVersion: detail.version, serviceId, slotId: slotB.id, reason: '民眾來電改期' }))).data
    assert.equal(detail.status, 'PENDING')
    assert.equal(detail.slot.id, slotB.id)
    assert.equal((await read('/api/v1/slots?serviceId=' + serviceId)).slots[0].status, 'AVAILABLE')
    const timeline = await read(appointments + '/' + first.id + '/logs')
    assert.deepEqual(timeline.map((l) => l.action), ['CREATED', 'STATUS_CHANGED', 'RESCHEDULED'])
    assert.equal(timeline[2].fromSlot.id, slotA.id)
    assert.equal(timeline[2].reason, '民眾來電改期')
    assert.equal(timeline[0].actor, null)

    // 改期後 B 有兩筆有效預約，名額不得調低到 1
    const slotBNow = await read(slotApi + '/' + slotB.id)
    assert.equal(slotBNow.activeCount, 2)
    const lower = await patch(slotApi + '/' + slotB.id, { expectedVersion: slotBNow.version, capacity: 1 })
    assert.match((await json(lower, 400)).error.fieldErrors.capacity[0], /2 筆/)

    // 內部備註、不受理後釋出名額
    detail = (await json(await patch(appointments + '/' + first.id + '/notes', { expectedVersion: detail.version, internalNote: '  已電話聯繫  ' }))).data
    assert.equal(detail.internalNote, '已電話聯繫')
    detail = (await json(await status(first.id, { expectedVersion: detail.version, status: 'REJECTED', reason: '測試結束' }))).data
    assert.deepEqual(detail.allowedStatuses, [])
    assert.equal((await json(await status(first.id, { expectedVersion: detail.version, status: 'CONFIRMED' }), 409)).error.code, 'INVALID_TRANSITION')

    // 時段：有預約紀錄後時間固定、名額不得低於有效預約數、不能移除仍有預約的服務
    const slotDetail = await read(slotApi + '/' + slotC.id)
    assert.equal(slotDetail.timeLocked, true)
    assert.equal(slotDetail.activeAppointments[0].reference, multi.reference)
    assert.equal((await patch(slotApi + '/' + slotC.id, { expectedVersion: slotDetail.version, startTime: '12:30', endTime: '13:30' })).status, 400)
    assert.equal((await patch(slotApi + '/' + slotC.id, { expectedVersion: slotDetail.version, serviceIds: [crypto.randomUUID()] })).status, 400)
    const closed = (await json(await patch(slotApi + '/' + slotD.id, { expectedVersion: (await read(slotApi + '/' + slotD.id)).version, isOpen: false, internalNote: '暫停' }))).data
    assert.equal(closed.isOpen, false)
    assert.equal((await read('/api/v1/slots?serviceId=' + serviceId)).slots[3].status, 'CLOSED')
    const listedSlots = await read(slotApi + '?from=' + date + '&to=' + date + '&serviceId=' + serviceId)
    assert.equal(listedSlots.length, 4)

    // 複製：預覽與實際建立結果一致，與既有時段重疊的項目逐項回報
    const target = taipeiDate(4)
    const copyBody = { sourceSlotIds: [slotA.id, slotB.id], targetDates: [target, date], dryRun: true }
    const preview = (await json(await post(slotApi + '/copy', copyBody))).data
    assert.deepEqual(preview.items.map((i) => i.status), ['CONFLICT', 'CONFLICT', 'READY', 'READY'])
    const copied = (await json(await post(slotApi + '/copy', { ...copyBody, dryRun: false }))).data
    assert.deepEqual(copied.items.map((i) => i.status), ['CONFLICT', 'CONFLICT', 'CREATED', 'CREATED'])
    assert.equal((await read(slotApi + '?from=' + target + '&to=' + target)).length, 2)

    // 內部行程：建立、驗證、列表與單筆
    const schedules = '/api/v1/admin/internal-schedules'
    const [dayA, dayB, dayC] = [taipeiDate(5), taipeiDate(6), taipeiDate(7)]
    const outing = (
      await json(await post(schedules, { title: '  法師外出  ', date: dayA, allDay: false, startTime: '09:00', endTime: '12:00' }), 201)
    ).data
    assert.equal(outing.title, '法師外出')
    assert.deepEqual([outing.note, outing.date, outing.startTime, outing.endTime, outing.version], [null, dayA, '09:00', '12:00', 1])
    const retreat = (await json(await post(schedules, { title: '閉關', note: ' 不接受預約 ', date: dayB, allDay: true, startTime: '10:00' }), 201)).data
    assert.deepEqual([retreat.allDay, retreat.startTime, retreat.endTime, retreat.note], [true, null, null, '不接受預約'])
    assert.equal(retreat.startsAt, new Date(dayB + 'T00:00:00+08:00').toISOString())
    assert.equal(retreat.endsAt, new Date(dayC + 'T00:00:00+08:00').toISOString())
    const missingTimes = (await json(await post(schedules, { title: '缺時間', date: dayA, allDay: false }), 400)).error
    assert.deepEqual(Object.keys(missingTimes.fieldErrors).sort(), ['endTime', 'startTime'])
    const backwards = await post(schedules, { title: '顛倒', date: dayA, allDay: false, startTime: '12:00', endTime: '11:00' })
    assert.ok((await json(backwards, 400)).error.fieldErrors.endTime)
    assert.ok((await json(await post(schedules, { title: '   ', date: dayA, allDay: true }), 400)).error.fieldErrors.title)
    assert.deepEqual((await read(schedules + '?from=' + dayA + '&to=' + dayB)).map((s) => s.id), [outing.id, retreat.id])
    assert.deepEqual((await read(schedules + '?from=' + dayB + '&to=' + dayB)).map((s) => s.id), [retreat.id])
    assert.equal((await send(schedules + '?from=' + dayB + '&to=' + dayA)).status, 400)
    assert.equal((await send(schedules)).status, 400)
    assert.equal((await read(schedules + '/' + outing.id)).title, '法師外出')
    assert.equal((await json(await send(schedules + '/' + crypto.randomUUID()), 404)).error.message, '找不到此內部行程')

    // 時段不能建立或移入內部行程的時間；先檢查時段重疊；前後相接可以；既有時段的其他欄位仍可修改
    const blockedSlot = (await json(await post(slotApi, { date: dayA, startTime: '10:00', endTime: '11:00', serviceIds: [serviceId] }), 409)).error
    assert.equal(blockedSlot.code, 'SLOT_BLOCKED')
    assert.equal(blockedSlot.message, '這段時間有內部行程：法師外出 09:00–12:00')
    assert.deepEqual(blockedSlot.fieldErrors.startTime, [blockedSlot.message])
    const allDayBlocked = (await json(await post(slotApi, { date: dayB, startTime: '18:00', endTime: '19:00', serviceIds: [serviceId] }), 409)).error
    assert.equal(allDayBlocked.message, '這段時間有內部行程：閉關 整天')
    const noon = await makeSlot('12:00', '13:00', 1, dayA)
    assert.equal(noon.deletable, true)
    const afternoon = await makeSlot('13:00', '14:00', 1, dayA)
    const meeting = (await json(await post(schedules, { title: '會議', date: dayA, allDay: false, startTime: '13:30', endTime: '15:00' }), 201)).data
    const overlapFirst = await post(slotApi, { date: dayA, startTime: '13:30', endTime: '14:30', serviceIds: [serviceId] })
    assert.equal((await json(overlapFirst, 409)).error.code, 'SLOT_OVERLAP')
    const moveIn = await patch(slotApi + '/' + noon.id, { expectedVersion: noon.version, startTime: '11:00', endTime: '12:00' })
    assert.equal((await json(moveIn, 409)).error.code, 'SLOT_BLOCKED')
    const kept = (await json(await patch(slotApi + '/' + afternoon.id, { expectedVersion: afternoon.version, capacity: 3 }))).data
    assert.equal(kept.capacity, 3)

    // 複製到有內部行程的日期：預覽與實際建立都回報衝突並列出行程
    const copyBlocked = { sourceSlotIds: [slotA.id], targetDates: [dayB, dayA], dryRun: true }
    for (const dryRun of [true, false]) {
      const result = (await json(await post(slotApi + '/copy', { ...copyBlocked, dryRun }))).data
      assert.deepEqual(result.items.map((i) => [i.targetDate, i.status, i.conflictScheduleIds]), [
        [dayA, 'CONFLICT', [outing.id]],
        [dayB, 'CONFLICT', [retreat.id]],
      ])
      assert.equal(result.items[0].message, '與內部行程重疊：法師外出 09:00–12:00')
      assert.equal(result.items[1].message, '與內部行程重疊：閉關 整天')
    }
    assert.deepEqual(preview.items.map((i) => i.conflictScheduleIds), [[], [], [], []])

    // 複製寫入時原時段已不存在：該項不算建立，操作紀錄只列實際建立的時段。
    // 以觸發器略過寫入，模擬預覽後原時段被刪除（無法在測試中穩定重現同時刪除）。
    const skipNote = '測試略過寫入'
    await json(await patch(slotApi + '/' + afternoon.id, { expectedVersion: kept.version, internalNote: skipNote }))
    await db
      .prepare(`CREATE TRIGGER test_skip_copy BEFORE INSERT ON slots WHEN NEW.internal_note='${skipNote}' BEGIN SELECT RAISE(IGNORE); END`)
      .run()
    try {
      const dayD = taipeiDate(8)
      const partial = (await json(await post(slotApi + '/copy', { sourceSlotIds: [noon.id, afternoon.id], targetDates: [dayD], dryRun: false }))).data
      assert.deepEqual(partial.items.map((i) => [i.startTime, i.status, i.message]), [
        ['12:00', 'CREATED', null],
        ['13:00', 'INVALID', '原時段已不存在'],
      ])
      assert.equal(partial.items[1].createdSlotId, null)
      assert.deepEqual([partial.okCount, partial.failedCount], [1, 1])
      assert.deepEqual((await read(slotApi + '?from=' + dayD + '&to=' + dayD)).map((s) => s.id), [partial.items[0].createdSlotId])
      const copyLog = (await read(logs + '?category=slot')).find((l) => l.action === 'slot.copied').changes
      assert.deepEqual([copyLog.createdSlotIds, copyLog.failedCount], [[partial.items[0].createdSlotId], 1])
    } finally {
      await db.prepare('DROP TRIGGER test_skip_copy').run()
    }

    // 修改內部行程：版本衝突、改成有時間須填時間、沒有變化不遞增版本；刪除後可在原時間建立時段
    const editSchedule = (id, body) => patch(schedules + '/' + id, body)
    assert.equal((await json(await editSchedule(retreat.id, { expectedVersion: 9, title: '改' }), 409)).error.code, 'EDIT_CONFLICT')
    assert.ok((await json(await editSchedule(retreat.id, { expectedVersion: 1, allDay: false }), 400)).error.fieldErrors.startTime)
    const timed = (await json(await editSchedule(retreat.id, { expectedVersion: 1, allDay: false, startTime: '08:00', endTime: '09:00' }))).data
    assert.deepEqual([timed.allDay, timed.startTime, timed.endTime, timed.version], [false, '08:00', '09:00', 2])
    const moved = (await json(await editSchedule(retreat.id, { expectedVersion: 2, date: dayC }))).data
    assert.deepEqual([moved.date, moved.startTime, moved.endTime, moved.version], [dayC, '08:00', '09:00', 3])
    assert.equal((await json(await editSchedule(retreat.id, { expectedVersion: 3, title: '閉關' }))).data.version, 3)
    assert.equal((await send(schedules + '/' + meeting.id + '?expectedVersion=2', token, { method: 'DELETE', headers })).status, 409)
    assert.equal((await send(schedules + '/' + meeting.id, token, { method: 'DELETE', headers })).status, 400)
    assert.equal((await send(schedules + '/' + meeting.id + '?expectedVersion=1', token, { method: 'DELETE', headers })).status, 204)
    assert.equal((await send(schedules + '/' + meeting.id)).status, 404)
    await makeSlot('14:00', '15:00', 1, dayA)
    await makeSlot('18:00', '19:00', 1, dayB)

    // 快速排一天：依開始時間排序，逐項回報；預覽與實際建立一致
    const batchApi = slotApi + '/batch'
    const batchBody = {
      date: dayC,
      items: [
        { startTime: '10:00', endTime: '11:00' },
        { startTime: '08:30', endTime: '09:30' },
        { startTime: '09:00', endTime: '10:00' },
        { startTime: '09:30', endTime: '10:30' },
        { startTime: '12:00', endTime: '11:00' },
      ],
      capacity: 2,
      serviceIds: [serviceId],
      internalNote: '  快速排程  ',
      dryRun: true,
    }
    const expectStatuses = (ready) => [
      ['08:30', 'CONFLICT'],
      ['09:00', ready],
      ['09:30', 'CONFLICT'],
      ['10:00', ready],
      ['12:00', 'INVALID'],
    ]
    const dry = (await json(await post(batchApi, batchBody))).data
    assert.deepEqual(dry.items.map((i) => [i.startTime, i.status]), expectStatuses('READY'))
    assert.deepEqual([dry.dryRun, dry.okCount, dry.failedCount], [true, 2, 3])
    assert.deepEqual(dry.items[0].conflictScheduleIds, [retreat.id])
    assert.equal(dry.items[0].message, '與內部行程重疊：閉關 08:00–09:00')
    assert.equal(dry.items[2].message, '與本次建立的其他時段重疊')
    assert.equal(dry.items[4].message, '結束時間必須晚於開始時間')
    assert.equal((await read(slotApi + '?from=' + dayC + '&to=' + dayC)).length, 0)
    const unknownService = await post(batchApi, { ...batchBody, serviceIds: [crypto.randomUUID()] })
    assert.ok((await json(unknownService, 400)).error.fieldErrors.serviceIds)
    assert.equal((await post(batchApi, { ...batchBody, items: [] })).status, 400)
    const past = (await json(await post(batchApi, { ...batchBody, date: taipeiDate(-1) }))).data
    assert.equal(past.items[0].message, '時間已過，不能建立')
    const made = (await json(await post(batchApi, { ...batchBody, dryRun: false }))).data
    assert.deepEqual(made.items.map((i) => [i.startTime, i.status]), expectStatuses('CREATED'))
    assert.deepEqual(made.items[2].conflictSlotIds, [made.items[1].createdSlotId])
    const daySlots = await read(slotApi + '?from=' + dayC + '&to=' + dayC)
    assert.deepEqual(daySlots.map((s) => s.id), [made.items[1].createdSlotId, made.items[3].createdSlotId])
    assert.ok(daySlots.every((s) => s.capacity === 2 && s.isOpen && s.internalNote === '快速排程' && s.deletable))
    assert.match((await json(await post(batchApi, batchBody))).data.items[1].message, /^與既有時段重疊/)

    // 刪除時段：沒有預約紀錄才可刪除；版本衝突；有紀錄的時段只能關閉
    const [first9, second10] = daySlots
    const removeSlot = (id, query = '') => send(slotApi + '/' + id + query, token, { method: 'DELETE', headers })
    assert.equal((await removeSlot(first9.id)).status, 400)
    assert.equal((await json(await removeSlot(first9.id, '?expectedVersion=' + (first9.version + 1)), 409)).error.code, 'EDIT_CONFLICT')
    assert.equal((await removeSlot(first9.id, '?expectedVersion=' + first9.version)).status, 204)
    assert.equal((await removeSlot(first9.id, '?expectedVersion=' + first9.version)).status, 404)
    assert.equal((await send(slotApi + '/' + first9.id)).status, 404)
    const slotANow = await read(slotApi + '/' + slotA.id)
    assert.equal(slotANow.deletable, false)
    const inUse = (await json(await removeSlot(slotA.id, '?expectedVersion=' + slotANow.version), 409)).error
    assert.deepEqual([inUse.code, inUse.message], ['SLOT_IN_USE', '此時段有預約紀錄，不能刪除；可以改為關閉'])
    // 改期離開、已無占用的時段仍有紀錄
    assert.equal((await read(slotApi + '/' + slotA.id)).appointmentCount, 0)

    // 一次刪除多個：各自判斷，略過的回報原因
    const ghost = crypto.randomUUID()
    const bulk = (await json(await post(slotApi + '/bulk-delete', { slotIds: [second10.id, slotA.id, ghost] }))).data
    assert.deepEqual(bulk.deletedIds, [second10.id])
    assert.deepEqual(bulk.skipped, [
      { id: slotA.id, reason: 'IN_USE', message: '此時段有預約紀錄，不能刪除；可以改為關閉' },
      { id: ghost, reason: 'NOT_FOUND', message: '找不到此時段' },
    ])
    assert.equal((await post(slotApi + '/bulk-delete', { slotIds: [ghost, ghost] })).status, 400)
    assert.equal((await post(slotApi + '/bulk-delete', { slotIds: [] })).status, 400)
    assert.equal((await read(slotApi + '?from=' + dayC + '&to=' + dayC)).length, 0)
    const slotLogs = await read(logs + '?category=slot&pageSize=100')
    for (const action of ['slot.deleted', 'slot.bulk_deleted', 'slot.batch_created']) assert.ok(slotLogs.some((l) => l.action === action), action)
    const bulkLog = slotLogs.find((l) => l.action === 'slot.bulk_deleted').changes
    assert.deepEqual([bulkLog.deletedIds, bulkLog.slots.map((s) => s.id), bulkLog.skipped.length], [[second10.id], [second10.id], 2])
    const scheduleLogs = await read(logs + '?resourceId=' + retreat.id)
    assert.deepEqual(scheduleLogs.map((l) => l.action).sort(), ['internal_schedule.created', 'internal_schedule.updated', 'internal_schedule.updated'])
    assert.ok((await read(logs + '?resourceId=' + meeting.id)).some((l) => l.action === 'internal_schedule.deleted'))

    // 下架服務前須確認未來的有效預約數
    const content = '/api/v1/admin/content/SERVICE/' + serviceEntry.id
    const impact = await read(content + '/impact')
    assert.equal(impact.futureActiveAppointments, 2)
    const entry = await read(content)
    const blocked = await post(content + '/unpublish', { expectedVersion: entry.draftVersion, reason: '測試' })
    assert.equal((await json(blocked, 409)).error.details.futureActiveAppointments, 2)

    // 匯出限主管；一般管理員可處理預約但不能匯出
    const csv = await send(appointments + '/export.csv?from=' + date + '&to=' + date)
    assert.equal(csv.status, 200)
    assert.match(csv.headers.get('content-type'), /text\/csv/)
    // 含 UTF-8 BOM，Excel 才會正確辨識中文；Response.text() 會去掉 BOM，所以看原始位元組
    const bytes = new Uint8Array(await csv.arrayBuffer())
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes)
    assert.ok(text.startsWith('預約編號'))
    assert.ok(text.includes(multi.reference))
    const staffId = crypto.randomUUID()
    await db
      .prepare('INSERT INTO editors(id,email,name,enabled,role,created,updated) VALUES(?,?,?,1,?,?,?)')
      .bind(staffId, 'staff@example.invalid', '一般管理員', 'ADMIN', new Date().toISOString(), new Date().toISOString())
      .run()
    const staff = await sign('staff@example.invalid')
    assert.equal((await send(appointments + '/export.csv', staff)).status, 403)
    assert.equal((await send(appointments, staff)).status, 200)
    assert.equal((await send(slotApi + '?from=' + date + '&to=' + date, staff)).status, 200)

    // 操作紀錄：預約、時段、服務設定都有紀錄，不含姓名電話
    const history = await read(logs + '?category=appointment')
    assert.ok(history.some((l) => l.action === 'appointment.rescheduled' && l.source === 'appointment_log'))
    assert.ok(history.some((l) => l.action === 'appointment.exported' && l.source === 'audit'))
    assert.doesNotMatch(JSON.stringify(history), /0912345678|測試申請人/)
    assert.ok((await read(logs + '?category=slot')).some((l) => l.action === 'slot.copied'))
    assert.ok((await read(logs + '?category=booking_service')).some((l) => l.resourceId === serviceId))

    // 後台與預約頁可在 Worker 顯示
    const browser = await chromium.launch()
    try {
      const page = await openPage(browser)
      await page.goto(origin + '/admin/appointments')
      await page.getByText(multi.reference).first().waitFor()
      await page.goto(origin + '/admin/booking-services')
      await page.getByText(service.name).first().waitFor()
      await page.getByRole('link', { name: '時段設定', exact: true }).first().waitFor()
      await page.goto(origin + '/appointment')
      await page.getByText(service.name).first().waitFor()
    } finally {
      await browser.close()
    }
  })
  await db.prepare('UPDATE editors SET enabled=0 WHERE id=?').bind(editor).run()
  assert.equal((await send('/api/v1/auth/me')).status, 403)
})
