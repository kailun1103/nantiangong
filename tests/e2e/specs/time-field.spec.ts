import { contentField, expectSaved } from '../support/admin-ui.ts'
import { taipeiDate } from '../support/booking.ts'
import { createEventDraft, readEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * 後台時間欄位（TimeField）：24 小時制、可直接輸入、整天每 5 分鐘一格的選單；
 * 結束時間選單只列開始之後的時間並標示長度。活動表單另有「整日活動」勾選框。
 * 時段行事曆的面板改用原生下拉選單（calendar/TimeSelect.tsx），同樣只列開始之後的時間並標示長度。
 */

function timePayload(payload: unknown): { startTime: unknown; endTime: unknown } {
  const p = payload as { startTime?: unknown; endTime?: unknown }
  return { startTime: p.startTime ?? null, endTime: p.endTime ?? null }
}

test.describe('後台時間欄位', () => {
  test('活動時間：直接輸入、從選單挑選、鍵盤操作、看不懂的輸入與整日活動', async ({ page, db, unique, supervisorRequest, loginAs }) => {
    const entry = await createEventDraft(supervisorRequest, db, { title: unique.name('E2E 時間欄位'), slug: unique.slug('time-field'), date: taipeiDate(5) })
    await loginAs('SUPERVISOR')
    await page.goto(`/admin/content/events/${entry.id}`)

    // 沒填時間：預設勾選整日，時間欄位隱藏
    const allDay = page.getByRole('checkbox', { name: /^整日活動/ })
    await expect(allDay).toBeChecked()
    await expect(contentField(page, '開始時間')).toHaveCount(0)

    await allDay.uncheck()
    const start = contentField(page, '開始時間')
    const end = contentField(page, '結束時間')
    await expect(start).toHaveAttribute('role', 'combobox')

    // 直接輸入 930，離開欄位後換成 09:30
    await start.fill('930')
    await start.press('Tab')
    await expect(start).toHaveValue('09:30')

    // 結束時間選單只列 09:30 之後，並標示長度
    await end.click()
    const endList = page.getByRole('listbox', { name: '選擇結束時間' })
    await expect(endList).toBeVisible()
    await expect(endList.getByRole('option').first()).toHaveText('09:35（5 分鐘）')
    await endList.getByRole('option', { name: /^11:00\s*（1 小時 30 分鐘）/ }).click()
    await expect(endList).toBeHidden()
    await expect(end).toHaveValue('11:00')

    await expectSaved(page)
    await expect.poll(async () => timePayload((await readEntry(db, entry.id)).draftPayload)).toEqual({ startTime: '09:30', endTime: '11:00' })

    // 鍵盤：↓ 打開選單停在目前時間，再 ↓ 移到下一格，Enter 確定
    await start.focus()
    await start.press('ArrowDown')
    const startList = page.getByRole('listbox', { name: '選擇開始時間' })
    await expect(startList).toBeVisible()
    await expect(startList.getByRole('option', { selected: true })).toHaveText(/^09:30/)
    await start.press('ArrowDown')
    await expect(start).toHaveValue('09:35')
    await start.press('Enter')
    await expect(startList).toBeHidden()
    await expect(start).toHaveValue('09:35')

    // 看不懂的輸入：提示並保留原本的時間
    await start.fill('abc')
    await start.press('Tab')
    await expect(page.getByText('看不懂「abc」，已還原為 09:35')).toBeVisible()
    await expect(start).toHaveValue('09:35')
    await expect(start).toHaveAttribute('aria-invalid', 'true')

    // 下午寫法換成 24 小時制
    await start.fill('下午2點半')
    await start.press('Enter')
    await expect(start).toHaveValue('14:30')
    await expect(page.getByText(/看不懂/)).toHaveCount(0)

    // 勾選整日：清掉兩個時間
    await allDay.check()
    await expect(start).toHaveCount(0)
    await expectSaved(page)
    await expect.poll(async () => timePayload((await readEntry(db, entry.id)).draftPayload)).toEqual({ startTime: null, endTime: null })
  })

  test('時段設定：結束時間選單只列開始之後的時間', async ({ page, loginAs }) => {
    await loginAs('SUPERVISOR')
    // 舊的新增時段網址導向時段行事曆，右側（手機為下方）開啟「新增時段」
    await page.goto('/admin/slots/new')
    await expect(page).toHaveURL(/\/admin\/slots\?(?:.*&)?panel=new(?:&|$)/)
    const panel = page.getByRole('complementary', { name: '時段編輯區' })
    await expect(panel.getByRole('heading', { name: /^新增時段/ })).toBeVisible()
    // 時段面板的時間是 24 小時制、每 5 分鐘一格的下拉選單（calendar/TimeSelect.tsx）
    const start = panel.getByLabel('開始', { exact: true })
    const end = panel.getByLabel('結束', { exact: true })

    await start.selectOption('14:00')
    await expect(start).toHaveValue('14:00')

    // 結束時間選單只列 14:00 之後，並標示長度
    const options = end.locator('option')
    await expect(options.first()).toHaveText('14:05（5 分）')
    await expect(options.last()).toHaveText('23:55（9時55分）')
    await expect(end.locator('option', { hasText: /^14:00/ })).toHaveCount(0)
  })
})
