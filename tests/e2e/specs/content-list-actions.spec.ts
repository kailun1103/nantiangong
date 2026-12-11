import type { APIRequestContext, APIResponse, Locator, Page, Response } from '@playwright/test'
import { callEndpoint, errorCode, isRecord, readPath, readString, resolveEndpoint } from '../support/api.ts'
import { followLink, nameContaining, openDialog, previewPath } from '../support/admin-ui.ts'
import { taipeiDate } from '../support/booking.ts'
import {
  createEntry,
  createEventDraft,
  createPublishedEvent,
  readEntry,
  saveDraft,
  singletonEntry,
  type ContentApiKind,
} from '../support/content.ts'
import type { E2EDatabase } from '../support/db.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * 內容列表（/admin/content/events、services、deities、priests）每列的「預覽」與「刪除」。
 * - 預覽：所有管理員都有；連到 /admin/preview/<event|service|deity|priest>/<id>，target=_blank，
 *   名稱含「預覽」、該列標題與「（另開分頁）」。
 * - 刪除：只有主管、且只在從未發布過的列出現。對話框標題「刪除「{標題}」？」，說明草稿與所有版本會永久刪除，
 *   按鈕「永久刪除」／「取消」；成功後通知「已刪除」，該列消失。
 *   後端：DELETE /api/v1/admin/content/{kind}/{id}?expectedVersion=N（204）；
 *   仍被其他內容的草稿引用（例：首頁草稿的精選道長）回 409 CONTENT_IN_USE，對話框列出引用來源。
 * 列表以 ?q=<唯一 slug> 篩選，只留下本測試建立的資料；前置資料由主管 API 建立，被測的操作走畫面。
 * 桌面是表格列（row）、手機是卡片（listitem），兩種版面以 CSS 切換，隱藏的一份不在無障礙樹中。
 */

const DELETE_ENDPOINT = '/api/v1/admin/content/{kind}/{id}'

function listPath(list: 'events' | 'services' | 'deities' | 'priests', query: string): string {
  return `/admin/content/${list}?q=${encodeURIComponent(query)}`
}

/** 列表中標題連結名稱「完全等於」title 的那一列（桌面表格列或手機卡片） */
function listRow(page: Page, title: string): Locator {
  const titleLink = page.getByRole('link', { name: title, exact: true })
  return page.getByRole('row').filter({ has: titleLink }).or(page.getByRole('listitem').filter({ has: titleLink }))
}

function previewLinkIn(row: Locator): Locator {
  return row.getByRole('link', { name: /預覽/ })
}

function deleteButtonIn(row: Locator): Locator {
  return row.getByRole('button', { name: /刪除/ })
}

/** 成功通知（ToastProvider：role=status 內的「操作通知」清單） */
function successToast(page: Page, title: string): Locator {
  return page.getByRole('list', { name: '操作通知' }).getByText(title, { exact: true })
}

/** 列表的預覽連結：名稱、另開分頁與目標網址 */
async function expectPreviewLink(row: Locator, title: string, previewKind: string, id: string): Promise<Locator> {
  const link = previewLinkIn(row)
  await expect(link).toBeVisible()
  await expect(link).toHaveAccessibleName(nameContaining('預覽', title, '（另開分頁）'))
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('href', nameContaining(previewPath(previewKind, id)))
  return link
}

/** 按預覽開新分頁，確認預覽工具列顯示該草稿的標題後關閉分頁 */
async function openPreviewAndCheck(page: Page, link: Locator, title: string, options: { heading?: boolean } = {}): Promise<void> {
  const preview = await followLink(page, link)
  expect(preview, '預覽應另開分頁').not.toBe(page)
  await expect(preview.getByRole('region', { name: '預覽工具列' })).toContainText(title)
  if (options.heading) await expect(preview.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await preview.close()
}

/** 開啟刪除對話框並檢查標題、說明與按鈕 */
async function openDeleteDialog(page: Page, row: Locator, title: string): Promise<Locator> {
  await deleteButtonIn(row).click()
  const dialog = openDialog(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: `刪除「${title}」？` })).toBeVisible()
  // 說明：草稿與所有版本會永久刪除
  await expect(dialog).toContainText('版本')
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '永久刪除', exact: true })).toBeVisible()
  return dialog
}

/** 在對話框按「永久刪除」，回傳瀏覽器送出的 DELETE 回應 */
async function confirmPermanentDelete(page: Page, dialog: Locator, id: string): Promise<Response> {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => candidate.request().method() === 'DELETE' && candidate.url().includes(id)),
    dialog.getByRole('button', { name: '永久刪除', exact: true }).click(),
  ])
  return response
}

async function entryExists(db: E2EDatabase, id: string): Promise<boolean> {
  return (await db.count('select count(*)::int as count from content_entries where id = $1', [id])) > 0
}

function revisionCount(db: E2EDatabase, id: string): Promise<number> {
  return db.count('select count(*)::int as count from content_revisions where entry_id = $1', [id])
}

/** 直接呼叫刪除 API（帶目前的 draft_version） */
async function deleteViaApi(request: APIRequestContext, db: E2EDatabase, kind: ContentApiKind, id: string): Promise<APIResponse> {
  const { draftVersion } = await readEntry(db, id)
  const target = resolveEndpoint([['DELETE', DELETE_ENDPOINT]], kind, id)
  return callEndpoint(request, { ...target, path: `${target.path}?expectedVersion=${draftVersion}` })
}

async function responseJson(response: APIResponse | Response): Promise<unknown> {
  const text = await response.text()
  return text === '' ? undefined : (JSON.parse(text) as unknown)
}

test.describe('內容列表的預覽與刪除', () => {
  test('主管在法會活動列表複製活動，預覽複本後永久刪除；重新整理後仍不存在', async ({ page, db, unique, loginAs, supervisorRequest }) => {
    const title = unique.name('E2E 列表操作法會')
    const slug = unique.slug('list-actions')
    const source = await createEventDraft(supervisorRequest, db, { title, slug, date: taipeiDate(30) })

    await loginAs('SUPERVISOR')
    const listUrl = listPath('events', slug)
    await page.goto(listUrl)
    const sourceRow = listRow(page, title)
    await expect(sourceRow).toBeVisible()

    // 複製為新草稿 → 進入複本的編輯頁（複本的 slug 為 <slug>-copy，仍符合篩選）
    await sourceRow.getByRole('button', { name: /複製為新草稿/ }).click()
    await expect(page).toHaveURL(/\/admin\/content\/events\/[0-9a-f-]{36}$/)
    const copyId = new URL(page.url()).pathname.split('/').at(-1) ?? ''
    expect(copyId).not.toBe(source.id)
    const copy = await readEntry(db, copyId)
    expect(copy.publishedRevisionId).toBeNull()
    const copyTitle = readString(copy.draftPayload, 'title')
    expect(copyTitle).not.toBe(title)

    await page.goto(listUrl)
    const copyRow = listRow(page, copyTitle)
    await expect(copyRow).toBeVisible()
    await expect(sourceRow).toBeVisible()

    // 預覽：另開分頁顯示複本草稿
    const preview = await expectPreviewLink(copyRow, copyTitle, 'event', copyId)
    await openPreviewAndCheck(page, preview, copyTitle, { heading: true })

    // 刪除：確認後 204、通知「已刪除」、該列消失，原活動不受影響
    const dialog = await openDeleteDialog(page, copyRow, copyTitle)
    const response = await confirmPermanentDelete(page, dialog, copyId)
    expect(response.status()).toBe(204)
    expect(new URL(response.url()).searchParams.get('expectedVersion')).toBe(String(copy.draftVersion))
    await expect(dialog).toBeHidden()
    await expect(successToast(page, '已刪除')).toBeVisible()
    await expect(copyRow).toHaveCount(0)
    await expect(sourceRow).toBeVisible()

    // DB：複本與所有版本都已移除，原活動仍在
    expect(await entryExists(db, copyId)).toBe(false)
    expect(await revisionCount(db, copyId)).toBe(0)
    expect(await entryExists(db, source.id)).toBe(true)

    // 重新整理：先等原活動出現（列表已載入），再確認複本不在
    await page.reload()
    await expect(sourceRow).toBeVisible()
    await expect(copyRow).toHaveCount(0)
  })

  test('發布過的活動列有預覽但沒有刪除，刪除 API 也拒絕', async ({ page, db, unique, loginAs, supervisorRequest }) => {
    const title = unique.name('E2E 已發布列表法會')
    const slug = unique.slug('list-published')
    // 日期已過：不佔官網「即將舉行」與首頁近期法會的位置
    const entry = await createPublishedEvent(supervisorRequest, db, { title, slug, date: taipeiDate(-40) })

    await loginAs('SUPERVISOR')
    await page.goto(listPath('events', slug))
    const row = listRow(page, title)
    const preview = await expectPreviewLink(row, title, 'event', entry.id)
    await expect(row.getByRole('link', { name: nameContaining('編輯', title) })).toBeVisible()
    await expect(deleteButtonIn(row)).toHaveCount(0)
    await openPreviewAndCheck(page, preview, title, { heading: true })

    // 主管直接呼叫 API：發布過的內容只能下架或封存
    const response = await deleteViaApi(supervisorRequest, db, 'EVENT', entry.id)
    expect(response.status()).toBe(409)
    expect(errorCode(await responseJson(response))).toBe('INVALID_TRANSITION')
    expect((await readEntry(db, entry.id)).publishedRevisionId).not.toBeNull()
  })

  test('ADMIN 在從未發布的草稿列看得到預覽、看不到刪除；刪除 API 回 403', async ({ page, db, unique, loginAs, supervisorRequest }) => {
    const title = unique.name('E2E 管理員列表法會')
    const slug = unique.slug('list-admin')
    const entry = await createEventDraft(supervisorRequest, db, { title, slug, date: taipeiDate(31) })

    await loginAs('ADMIN')
    await page.goto(listPath('events', slug))
    const row = listRow(page, title)
    const preview = await expectPreviewLink(row, title, 'event', entry.id)
    await expect(row.getByRole('link', { name: nameContaining('編輯', title) })).toBeVisible()
    await expect(deleteButtonIn(row)).toHaveCount(0)
    await openPreviewAndCheck(page, preview, title, { heading: true })

    const response = await deleteViaApi(page.context().request, db, 'EVENT', entry.id)
    expect(response.status()).toBe(403)
    expect(errorCode(await responseJson(response))).toBe('FORBIDDEN')
    expect(await entryExists(db, entry.id)).toBe(true)
  })

  const NON_EVENT_LISTS = [
    { list: 'deities', kind: 'DEITY', previewKind: 'deity', label: '神明與護法', itemLabel: 'E2E 列表神明' },
    { list: 'services', kind: 'SERVICE', previewKind: 'service', label: '服務介紹', itemLabel: 'E2E 列表服務' },
  ] as const

  for (const target of NON_EVENT_LISTS) {
    test(`主管在${target.label}列表預覽從未發布的草稿；取消不刪除，永久刪除後該列消失`, async ({ page, db, unique, loginAs, supervisorRequest }) => {
      const name = unique.name(target.itemLabel)
      const slug = unique.slug(`list-${target.previewKind}`)
      const entry = await createEntry(supervisorRequest, db, target.kind, { slug, payload: { kind: target.kind, name } })
      expect(entry.publishedRevisionId).toBeNull()

      await loginAs('SUPERVISOR')
      await page.goto(listPath(target.list, slug))
      const row = listRow(page, name)
      const preview = await expectPreviewLink(row, name, target.previewKind, entry.id)
      await openPreviewAndCheck(page, preview, name)

      // 取消：對話框關閉，資料不動
      let dialog = await openDeleteDialog(page, row, name)
      await dialog.getByRole('button', { name: '取消', exact: true }).click()
      await expect(dialog).toBeHidden()
      await expect(row).toBeVisible()
      expect(await entryExists(db, entry.id)).toBe(true)

      dialog = await openDeleteDialog(page, row, name)
      const response = await confirmPermanentDelete(page, dialog, entry.id)
      expect(response.status()).toBe(204)
      await expect(dialog).toBeHidden()
      await expect(successToast(page, '已刪除')).toBeVisible()
      await expect(row).toHaveCount(0)

      expect(await entryExists(db, entry.id)).toBe(false)
      expect(await revisionCount(db, entry.id)).toBe(0)
      if (target.kind === 'SERVICE') {
        // 新增服務時建立的預約設定一併移除
        expect(await db.count('select count(*)::int as count from booking_services where content_entry_id = $1', [entry.id])).toBe(0)
      }

      // 篩選只剩這一筆：重新整理後是「沒有符合篩選條件的資料」
      await page.reload()
      await expect(page.getByRole('main').getByText('沒有符合篩選條件的資料', { exact: true })).toBeVisible()
      await expect(row).toHaveCount(0)
    })
  }

  test('道長仍被首頁草稿的精選道長引用時不能刪除並列出引用來源；移除引用後可刪除', async ({
    page,
    db,
    unique,
    loginAs,
    supervisorRequest,
    lockSiteSettings,
  }) => {
    // 會改首頁草稿：取得全站設定鎖，結束時把首頁草稿寫回原內容（不發布）
    await lockSiteSettings()
    const home = await singletonEntry(db, 'HOME')
    const originalDraft = home.draftPayload
    if (!isRecord(originalDraft)) throw new Error(`首頁草稿格式不符：${JSON.stringify(originalDraft)}`)

    const name = unique.name('E2E 列表道長')
    const slug = unique.slug('list-priest')
    const priest = await createEntry(supervisorRequest, db, 'PRIEST', { slug, payload: { kind: 'PRIEST', name } })

    let restored = false
    const restoreHome = async () => {
      if (restored) return
      await saveDraft(supervisorRequest, db, home, originalDraft)
      restored = true
    }

    try {
      // 首頁草稿的精選道長只放這位（未發布的道長可以先放進草稿）
      await saveDraft(supervisorRequest, db, home, { ...originalDraft, featuredPriestIds: [priest.id] })
      expect(readPath((await singletonEntry(db, 'HOME')).draftPayload, 'featuredPriestIds')).toEqual([priest.id])

      await loginAs('SUPERVISOR')
      await page.goto(listPath('priests', slug))
      const row = listRow(page, name)
      const preview = await expectPreviewLink(row, name, 'priest', priest.id)
      await openPreviewAndCheck(page, preview, name)

      // 被引用：409 CONTENT_IN_USE，對話框保持開啟並列出「首頁」的引用
      const dialog = await openDeleteDialog(page, row, name)
      const blocked = await confirmPermanentDelete(page, dialog, priest.id)
      expect(blocked.status()).toBe(409)
      const body = await responseJson(blocked)
      expect(errorCode(body)).toBe('CONTENT_IN_USE')
      expect(readPath(body, 'error.references')).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'HOME' })]))
      await expect(dialog).toBeVisible()
      await expect(dialog).toContainText('引用')
      await expect(dialog.getByRole('listitem').filter({ hasText: '首頁' }).first()).toBeVisible()
      expect(await entryExists(db, priest.id)).toBe(true)

      // 關閉對話框（Esc：原生 <dialog> 的取消），該列仍在
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(row).toBeVisible()

      // 首頁草稿移除引用後再刪除：成功
      await restoreHome()
      await page.reload()
      await expect(row).toBeVisible()
      const retry = await openDeleteDialog(page, row, name)
      const deleted = await confirmPermanentDelete(page, retry, priest.id)
      expect(deleted.status()).toBe(204)
      await expect(retry).toBeHidden()
      await expect(successToast(page, '已刪除')).toBeVisible()
      await expect(row).toHaveCount(0)
      expect(await entryExists(db, priest.id)).toBe(false)
      expect(await revisionCount(db, priest.id)).toBe(0)
    } finally {
      await restoreHome()
    }
  })
})
