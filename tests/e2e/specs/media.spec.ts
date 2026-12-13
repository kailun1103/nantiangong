import type { Locator, Page } from '@playwright/test'
import { credentialsOf } from '../support/admins.ts'
import { endpoint, errorCode, readJson, readPath } from '../support/api.ts'
import { expectSaved, nameContaining, openDialog, publishFromEditor } from '../support/admin-ui.ts'
import { apiUrl, sendMutation } from '../support/auth.ts'
import { taipeiDate } from '../support/booking.ts'
import { createEventDraft, readEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import {
  createTestImage,
  findMediaByFilename,
  imageSize,
  mediaUrl,
  parseMediaUrl,
  readMedia,
  uploadMediaViaApi,
  waitForMediaReady,
} from '../support/media.ts'

/*
 * 必跑流程：媒體上傳／選圖／焦點、引用刪除限制與手機操作（handoff §6、verification §4）。
 * 對應驗收：
 *   M03：衍生圖已依 EXIF 轉正；官網使用衍生圖（手機不載最大尺寸），焦點與編輯時設定一致。
 *   M04：被草稿引用的圖片不能回收，畫面列出使用位置；未引用者主管可回收與還原，ADMIN 無權。
 *   M05（E2E 部分）：匿名不能取原檔或只被草稿引用的圖；發布後公開圖可匿名載入。
 *   U01：本檔在桌面與手機 project 都執行（desktop-／mobile-chromium；WebKit 設定為 desktop-／mobile-webkit）。
 * 測試圖片執行時以 sharp 產生（support/media.ts），內容唯一，不使用 assets 下的原始照片。
 * 名稱依 media agent 回覆：上傳照片、處理中／可使用、使用位置、移到回收桶／還原、
 * MediaPicker 的「選擇圖片」對話框（下一步：調整顯示 → 水平焦點／垂直焦點（0–1）、放大 → 使用這張圖片）、替代文字。
 */

/** 對話框內名稱為標題的可選項目（option、radio 或 button 皆可） */
function pickerItem(dialog: Locator, title: string): Locator {
  const name = nameContaining(title)
  return dialog.getByRole('option', { name }).or(dialog.getByRole('radio', { name })).or(dialog.getByRole('button', { name })).first()
}

/** 媒體詳細頁按「移到回收桶」，有確認對話框時一併確認 */
async function moveToTrash(page: Page): Promise<void> {
  await page.getByRole('button', { name: '移到回收桶' }).click()
  const dialog = openDialog(page)
  const confirmation = await dialog.waitFor({ state: 'visible', timeout: 3000 }).then(
    () => true,
    () => false,
  )
  if (confirmation) await dialog.getByRole('button', { name: /移到回收桶|確認/ }).last().click()
}

/** 關閉仍開著的對話框（例：失敗訊息顯示在對話框內） */
async function closeDialogIfOpen(page: Page): Promise<void> {
  if (await openDialog(page).isVisible()) await page.keyboard.press('Escape')
  await expect(openDialog(page)).toBeHidden()
}

test.describe('媒體庫', () => {
  test('上傳照片後等待處理完成；衍生圖已依 EXIF 方向轉正', async ({ page, db, unique, loginAs }) => {
    await loginAs('ADMIN')
    // 實際存成 1200×800（橫），EXIF 方向 6：正確方向是 800×1200（直）
    const image = await createTestImage({ baseName: unique.slug('upload'), width: 1200, height: 800, orientation: 6 })

    await page.goto('/admin/media')
    // 檔案欄位包在 label「上傳照片」內（role=button）；區塊 section 也叫「上傳照片」，以角色區分
    await page.getByRole('button', { name: '上傳照片', exact: true }).setInputFiles({ name: image.name, mimeType: image.mimeType, buffer: image.buffer })
    await expect.poll(async () => (await findMediaByFilename(db, image.name))?.status, { timeout: 30_000 }).toBe('READY')
    const media = await findMediaByFilename(db, image.name)
    if (!media) throw new Error('找不到剛上傳的媒體')

    await expect(page.getByText('可使用').first()).toBeVisible()
    await expect(page.getByRole('link', { name: nameContaining(image.name.replace(/\.jpg$/, '')) }).first()).toBeVisible()

    const variant = await page.context().request.get(mediaUrl(media.id, 'w400'))
    expect(variant.status()).toBe(200)
    const size = await imageSize(await variant.body())
    expect(size.format).toBe('webp')
    expect(size.height).toBeGreaterThan(size.width)
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(400)
  })

  test('在活動編輯頁選圖並設定焦點；發布後官網用衍生圖與同一焦點，匿名可載入公開圖', async ({ page, db, request, unique, loginAs, openSession }, testInfo) => {
    await loginAs('SUPERVISOR')
    const api = page.context().request
    const image = await createTestImage({ baseName: unique.slug('cover'), width: 2400, height: 1600 })
    const mediaId = await uploadMediaViaApi(api, image)
    await waitForMediaReady(db, mediaId)
    const mediaTitle = (await readMedia(db, mediaId)).title

    const slug = unique.slug('event-cover')
    const entry = await createEventDraft(api, db, { title: unique.name('E2E 封面測試活動'), slug, date: taipeiDate(12) })

    // M05：只被草稿使用（尚未發布）時匿名取不到
    expect([403, 404]).toContain((await request.get(mediaUrl(mediaId, 'w960'))).status())
    expect((await request.get(apiUrl(`/api/v1/admin/media/${mediaId}/original`))).status()).toBe(401)

    await page.goto(`/admin/content/events/${entry.id}`)
    const cover = page.getByRole('group', { name: /封面圖片/ })
    await cover.getByRole('button', { name: '選擇圖片' }).click()
    const picker = page.getByRole('dialog', { name: /選擇圖片|調整顯示/ })
    await picker.getByLabel('搜尋').fill(mediaTitle)
    await pickerItem(picker, mediaTitle).click()
    await picker.getByRole('button', { name: '下一步：調整顯示' }).click()
    await expect(picker.getByRole('heading', { name: '調整顯示' })).toBeVisible()
    await picker.getByLabel('水平焦點').fill('0.25')
    await picker.getByLabel('垂直焦點').fill('0.75')
    await picker.getByLabel('放大', { exact: true }).fill('1.5')
    await picker.getByRole('button', { name: '使用這張圖片' }).click()
    await expect(picker).toBeHidden()

    const alt = `E2E 封面替代文字 ${unique.suffix}`
    await cover.getByLabel('替代文字').fill(alt)
    await expectSaved(page)
    await expect
      .poll(async () => readPath((await readEntry(db, entry.id)).draftPayload, 'cover'))
      .toMatchObject({ mediaId, alt, focalX: 0.25, focalY: 0.75, zoom: 1.5 })

    // 再次開啟「調整顯示」：帶入目前的設定，取消不會改動
    await cover.getByRole('button', { name: '調整顯示' }).click()
    await expect(picker.getByLabel('放大', { exact: true })).toHaveValue('1.5')
    await picker.getByRole('button', { name: '取消' }).click()
    await expect(picker).toBeHidden()

    await publishFromEditor(page)
    await expect.poll(async () => (await readEntry(db, entry.id)).publishedRevisionId).not.toBeNull()

    // 官網：匿名訪客（沿用本 project 的裝置寬度）
    const publicPage = await openSession()
    await publicPage.goto(`/events/${slug}`)
      const img = publicPage.locator(`img[src*="/media/${mediaId}/"], img[srcset*="/media/${mediaId}/"]`).first()
      await expect(img).toBeVisible()
      await expect(img).toHaveAttribute('alt', alt)
      await expect.poll(async () => img.evaluate((element) => (element as HTMLImageElement).currentSrc)).toContain(`/media/${mediaId}/`)
      const current = parseMediaUrl(await img.evaluate((element) => (element as HTMLImageElement).currentSrc))
      expect(current?.mediaId).toBe(mediaId)
      // 手機 project（mobile-chromium、mobile-webkit）不載最大尺寸
      if (testInfo.project.name.startsWith('mobile-')) expect(current?.variant).not.toBe('w2400')
    expect(await img.evaluate((element) => getComputedStyle(element).objectPosition)).toBe('25% 75%')
    expect(await img.evaluate((element) => getComputedStyle(element).scale)).toBe('1.5')

    // M05：發布後公開圖可匿名載入，原檔仍需登入
    const publicVariant = await request.get(mediaUrl(mediaId, 'w960'))
    expect(publicVariant.status()).toBe(200)
    expect(publicVariant.headers()['content-type']).toContain('image/webp')
    expect((await request.get(apiUrl(`/api/v1/admin/media/${mediaId}/original`))).status()).toBe(401)
  })

  test('被草稿引用的圖片不能回收並列出使用位置；未引用者主管可回收與還原，ADMIN 無權', async ({
    page,
    db,
    unique,
    loginAs,
    createAdmin,
    openSession,
  }) => {
    await loginAs('SUPERVISOR')
    const api = page.context().request
    const used = await uploadMediaViaApi(api, await createTestImage({ baseName: unique.slug('used') }))
    const unused = await uploadMediaViaApi(api, await createTestImage({ baseName: unique.slug('unused') }))
    await waitForMediaReady(db, used)
    await waitForMediaReady(db, unused)
    const eventTitle = unique.name('E2E 引用圖片活動')
    const entry = await createEventDraft(api, db, {
      title: eventTitle,
      slug: unique.slug('event-ref'),
      date: taipeiDate(13),
      cover: { mediaId: used, alt: '被引用的封面' },
    })

    // 使用位置：內容名稱、草稿標示，可直接導向編輯頁
    await page.goto(`/admin/media/${used}`)
    await expect(page.getByRole('heading', { name: '使用位置' })).toBeVisible()
    const usage = page.getByRole('link', { name: nameContaining(eventTitle) })
    await expect(usage).toBeVisible()
    await expect(page.getByText('草稿').first()).toBeVisible()

    await moveToTrash(page)
    await expect(page.getByRole('alert').filter({ hasText: '使用中' }).first()).toBeVisible()
    await closeDialogIfOpen(page)
    expect((await readMedia(db, used)).trashed).toBe(false)
    const conflict = await sendMutation(api, 'POST', endpoint('POST', ['/api/v1/admin/media/{id}/trash'], used))
    expect(conflict.status()).toBe(409)
    expect(errorCode(await readJson(conflict))).toBe('MEDIA_IN_USE')

    await usage.click()
    await expect(page).toHaveURL(new RegExp(`/admin/content/events/${entry.id}`))

    // 未引用：主管回收、還原
    await page.goto(`/admin/media/${unused}`)
    await moveToTrash(page)
    await expect.poll(async () => (await readMedia(db, unused)).trashed).toBe(true)
    await page.getByRole('button', { name: '還原' }).click()
    await expect.poll(async () => (await readMedia(db, unused)).trashed).toBe(false)

    // ADMIN：沒有回收按鈕，API 回 403
    const adminPage = await openSession(credentialsOf(await createAdmin({ role: 'ADMIN' })))
    await adminPage.goto(`/admin/media/${unused}`)
    await expect(adminPage.getByRole('heading', { name: '使用位置' })).toBeVisible()
    await expect(adminPage.getByRole('button', { name: '移到回收桶' })).toHaveCount(0)
    const forbidden = await sendMutation(adminPage.context().request, 'POST', endpoint('POST', ['/api/v1/admin/media/{id}/trash'], unused))
    expect(forbidden.status()).toBe(403)
  })
})
