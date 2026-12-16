import { randomInt } from 'node:crypto'
import type { Locator, Page } from '@playwright/test'
import { Client } from 'pg'
import { openDialog } from '../support/admin-ui.ts'
import { endpoint, errorCode, readJson, readPath } from '../support/api.ts'
import { sendMutation } from '../support/auth.ts'
import {
  addCalendarDays,
  createSlot,
  enableOnlineBooking,
  insertPendingAppointment,
  internalSchedulesOnDate,
  randomMobile,
  slotsOnDate,
  taipeiDate,
  weekdayOf,
  type BookableServiceInfo,
} from '../support/booking.ts'
import type { E2EDatabase } from '../support/db.ts'
import { getE2EEnvironment } from '../support/env.ts'
import { expect, test as base } from '../support/fixtures.ts'

/*
 * 時段行事曆（/admin/slots）：月／週／日／列表、右側面板（手機為下方滑出的編輯區）、
 * 當天清單的開放開關與名額加減、新增時段（選單、點週檢視空白時間）、重疊提示與「改成」、
 * 快速排一天、複製這一天、內部行程擋住新時段、刪除沒有預約紀錄的時段，以及提示訊息的「復原」。
 * 畫面文字以 prototypes/slot-calendar.html 與 apps/web/src/components/admin/booking/calendar/* 為準。
 *
 * 資料隔離：每個測試用 claimDays 取得「空白的日期」（今天＋45～330 天，沒有時段也沒有內部行程），
 * 以 PostgreSQL advisory lock 鎖住到測試結束，平行執行的測試（含另一個 project）不會選到同一天；
 * 其他 spec 的時段都在 30 天內，不會出現在這些日期。時段以 DB helper 建立（createSlot 指定日期與開始時間）。
 */

/** advisory lock 的第一個鍵（fixtures.ts 用 20052） */
const DAY_LOCK_CLASS = 20053
const FAR_MIN = 45
const FAR_MAX = 330

interface ClaimOptions {
  /** 另外鎖住之後第 1～weeks 週的同一天（複製到下週、之後 4 週用） */
  weeks?: number
}

const test = base.extend<{ claimDays: (options?: ClaimOptions) => Promise<string[]> }>({
  claimDays: async ({ db }, use) => {
    let client: Client | undefined
    const mine = new Set<number>()
    await use(async ({ weeks = 0 } = {}) => {
      if (!client) {
        client = new Client({ connectionString: getE2EEnvironment().databaseUrl })
        await client.connect()
      }
      const connection = client
      for (let attempt = 0; attempt < 200; attempt++) {
        const first = taipeiDate(randomInt(FAR_MIN, FAR_MAX))
        const days = Array.from({ length: weeks + 1 }, (_, i) => addCalendarDays(first, 7 * i))
        const keys = days.map(dayKey)
        if (keys.some((key) => mine.has(key))) continue
        const locked: number[] = []
        for (const key of keys) {
          const result = await connection.query<{ ok: boolean }>('select pg_try_advisory_lock($1, $2) as ok', [DAY_LOCK_CLASS, key])
          if (!result.rows[0]?.ok) break
          locked.push(key)
        }
        if (locked.length === keys.length && (await daysAreEmpty(db, days))) {
          for (const key of keys) mine.add(key)
          return days
        }
        for (const key of locked) await connection.query('select pg_advisory_unlock($1, $2)', [DAY_LOCK_CLASS, key])
      }
      throw new Error('找不到空白的日期')
    })
    // 連線結束時 session 層級的 advisory lock 一併釋放
    if (client) await client.end()
  },
})

function dayKey(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000)
}

async function daysAreEmpty(db: E2EDatabase, days: readonly string[]): Promise<boolean> {
  for (const day of days) {
    if ((await slotsOnDate(db, day)).length > 0) return false
    if ((await internalSchedulesOnDate(db, day)).length > 0) return false
  }
  return true
}

// ── 畫面文字（apps/web/src/components/admin/booking/calendar/daySummary.ts） ─────────────

function parts(date: string): { month: number; day: number; weekday: string } {
  const [, month, day] = date.split('-').map(Number)
  return { month: month ?? 0, day: day ?? 0, weekday: weekdayOf(date) }
}

/** 面板標題與月曆日期：12 月 17 日（四） */
function monthDay(date: string): string {
  const { month, day, weekday } = parts(date)
  return `${month} 月 ${day} 日（${weekday}）`
}

/** 提示訊息與列表：12/17（四） */
function shortDay(date: string): string {
  const { month, day, weekday } = parts(date)
  return `${month}/${day}（${weekday}）`
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 名稱以這些文字開頭（依序出現） */
function startsWith(...texts: string[]): RegExp {
  return new RegExp(`^${texts.map(escapeRegExp).join('.*')}`)
}

// ── 畫面位置 ─────────────────────────────────────────────────

function workspaceUrl(params: Record<string, string>): string {
  return `/admin/slots?${new URLSearchParams(params).toString()}`
}

/** 右側面板（手機為下方滑出的編輯區） */
function panel(page: Page): Locator {
  return page.getByRole('complementary', { name: '時段編輯區' })
}

function calendar(page: Page): Locator {
  return page.getByRole('region', { name: '時段日曆' })
}

function viewButton(page: Page, label: '月' | '週' | '日' | '列表'): Locator {
  return page.getByRole('group', { name: '顯示方式' }).getByRole('button', { name: label, exact: true })
}

/** 面板裡的欄位（label 完全相同，避免「開始」撞到「休息開始」） */
function field(page: Page, label: string): Locator {
  return panel(page).getByLabel(label, { exact: true })
}

/** 當天清單的一列（時段） */
function dayRow(page: Page, start: string, end: string): Locator {
  return panel(page).getByRole('listitem').filter({ hasText: `${start}–${end}` })
}

/** 開放開關（role=switch）：名稱「09:00–10:00 開放預約」 */
function openSwitch(page: Page, start: string, end: string): Locator {
  return panel(page).getByRole('switch', { name: `${start}–${end} 開放預約` })
}

/** 提示訊息（WorkspaceToasts：清單「提示訊息」的一列） */
function toast(page: Page, message: RegExp): Locator {
  return page.getByRole('list', { name: '提示訊息' }).getByRole('listitem').filter({ hasText: message })
}

/** 焦點移到提示的「復原」上：提示暫停計時、不會在檢查資料庫時自動消失 */
async function holdToast(page: Page, message: RegExp): Promise<void> {
  await toast(page, message).getByRole('button', { name: '復原' }).focus()
}

async function undoFrom(page: Page, message: RegExp): Promise<void> {
  await toast(page, message).getByRole('button', { name: '復原' }).click()
  await expect(toast(page, /^已復原$/)).toBeVisible()
}

/** 開啟某天的時段清單（不指定 view：桌面預設月、手機預設日） */
async function openDay(page: Page, date: string, view?: 'month' | 'week' | 'day' | 'list'): Promise<void> {
  await page.goto(workspaceUrl({ ...(view ? { view } : {}), date, panel: 'day', pday: date }))
  await expect(panel(page).getByRole('heading', { name: startsWith(monthDay(date)) })).toBeVisible()
}

/** 面板的「新增」選單 */
async function chooseAdd(page: Page, item: '一個時段' | '快速排一天' | '內部行程'): Promise<void> {
  await panel(page).getByRole('button', { name: '新增', exact: true }).click()
  await page.getByRole('menu', { name: '新增' }).getByRole('menuitem', { name: item }).click()
}

async function expectSlots(db: E2EDatabase, date: string, expected: Array<{ start: string; end: string }>): Promise<void> {
  await expect.poll(async () => (await slotsOnDate(db, date)).map(({ start, end }) => ({ start, end }))).toEqual(expected)
}

async function seedSlot(
  db: E2EDatabase,
  service: BookableServiceInfo,
  date: string,
  startTime: string,
  options: { capacity?: number; minutes?: number; internalNote?: string } = {},
) {
  return createSlot(db, {
    serviceIds: [service.serviceId],
    date,
    startTime,
    durationMinutes: options.minutes ?? 60,
    capacity: options.capacity ?? 2,
    ...(options.internalNote === undefined ? {} : { internalNote: options.internalNote }),
  })
}

// ── 測試 ─────────────────────────────────────────────────────

test.describe('時段行事曆', () => {
  test('打開頁面：桌面預設月檢視與今天的時段清單；切換月／週／日／列表', async ({ page, db, request, loginAs, claimDays, isMobile }) => {
    test.skip(isMobile, '手機預設日檢視、編輯區收起，見最後一個測試')
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    await seedSlot(db, service, day, '09:00', { capacity: 2 })
    await loginAs('SUPERVISOR')

    // 不帶參數：月檢視，右側是今天的時段清單
    await page.goto('/admin/slots')
    await expect(page.getByRole('heading', { level: 1, name: '時段設定' })).toBeVisible()
    await expect(viewButton(page, '月')).toHaveAttribute('aria-pressed', 'true')
    const today = taipeiDate(0)
    await expect(panel(page).getByRole('heading', { name: startsWith(monthDay(today)) })).toBeVisible()
    await expect(panel(page).getByRole('heading', { name: startsWith(monthDay(today)) })).toContainText('今天')

    // 指定日期：月曆格的日期按鈕名稱含當天摘要
    await openDay(page, day)
    const { month } = parts(day)
    await expect(page.getByRole('heading', { name: `${day.slice(0, 4)} 年 ${month} 月` })).toBeVisible()
    await expect(calendar(page).getByRole('button', { name: `${monthDay(day)}，1 個時段，剩 2 位` })).toBeVisible()
    await expect(dayRow(page, '09:00', '10:00')).toContainText('剩 2 位')

    // 週：看得到時段方塊；網址記住檢視方式
    await viewButton(page, '週').click()
    await expect(viewButton(page, '週')).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/[?&]view=week(?:&|$)/)
    await expect(calendar(page).getByRole('button', { name: startsWith('09:00–10:00') })).toBeVisible()

    // 日：標題是這一天
    await viewButton(page, '日').click()
    await expect(viewButton(page, '日')).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/[?&]view=day(?:&|$)/)
    await expect(page.getByRole('heading', { name: `${day.slice(0, 4)} 年 ${month} 月 ${parts(day).day} 日（${parts(day).weekday}）` })).toBeVisible()
    await expect(calendar(page).getByRole('button', { name: startsWith('09:00–10:00') })).toBeVisible()

    // 列表：這個月的時段一列一段，「編輯」在右側開啟
    await viewButton(page, '列表').click()
    await expect(viewButton(page, '列表')).toHaveAttribute('aria-pressed', 'true')
    const table = calendar(page).getByRole('table', { name: '時段列表' })
    const row = table.getByRole('row').filter({ hasText: `${shortDay(day)} 09:00–10:00` })
    await expect(row).toContainText('剩 2 位')
    await row.getByRole('button', { name: startsWith('編輯') }).click()
    await expect(panel(page).getByRole('heading', { name: startsWith('09:00–10:00') })).toBeVisible()

    // 回到月
    await viewButton(page, '月').click()
    await expect(viewButton(page, '月')).toHaveAttribute('aria-pressed', 'true')
  })

  test('當天清單的開放開關：關閉後可以復原', async ({ page, db, request, loginAs, claimDays }) => {
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    const slot = await seedSlot(db, service, day, '09:00', { capacity: 2 })
    await loginAs('SUPERVISOR')
    await openDay(page, day)

    const toggle = openSwitch(page, '09:00', '10:00')
    await expect(toggle).toBeChecked()
    await toggle.click()
    const closed = new RegExp(`^已關閉 ${escapeRegExp(shortDay(day))} 09:00–10:00`)
    await expect(toast(page, closed)).toBeVisible()
    await holdToast(page, closed)
    await expect(toggle).not.toBeChecked()
    await expect(dayRow(page, '09:00', '10:00')).toContainText('關閉')
    await expect.poll(async () => (await slotsOnDate(db, day))[0]?.isOpen).toBe(false)

    await undoFrom(page, closed)
    await expect.poll(async () => (await slotsOnDate(db, day))[0]?.isOpen).toBe(true)
    await expect(toggle).toBeChecked()
    await expect(dayRow(page, '09:00', '10:00')).toContainText('剩 2 位')
    // 復原是改回原本的值，不是重建
    expect((await slotsOnDate(db, day))[0]?.id).toBe(slot.id)
  })

  test('當天清單的名額加減：不能少於已預約人數', async ({ page, db, request, unique, loginAs, claimDays }) => {
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    const slot = await seedSlot(db, service, day, '09:00', { capacity: 2 })
    await insertPendingAppointment(db, {
      service,
      slot,
      applicant: { name: unique.name('名額加減'), phone: randomMobile() },
      createdAt: new Date(),
    })
    await loginAs('SUPERVISOR')
    await openDay(page, day)

    const row = dayRow(page, '09:00', '10:00')
    await expect(row).toContainText('剩 1 位')
    // 點一下這一列展開細節（名額、服務、預約）
    await row.getByRole('button', { name: startsWith('09:00–10:00') }).click()
    const plus = row.getByRole('button', { name: '09:00–10:00 名額加一' })
    const minus = row.getByRole('button', { name: '09:00–10:00 名額減一' })

    await plus.click()
    await expect(row).toContainText('剩 2 位')
    await expect.poll(async () => (await slotsOnDate(db, day))[0]?.capacity).toBe(3)

    await minus.click()
    await expect.poll(async () => (await slotsOnDate(db, day))[0]?.capacity).toBe(2)
    await minus.click()
    await expect.poll(async () => (await slotsOnDate(db, day))[0]?.capacity).toBe(1)
    await expect(row).toContainText('已滿')
    // 已預約 1 人：名額不能再減
    await expect(minus).toBeDisabled()
  })

  test('新增時段（「新增」選單）：預設接在最後一段之後、沿用長度與服務', async ({ page, db, request, loginAs, claimDays }) => {
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    await seedSlot(db, service, day, '09:00', { capacity: 3 })
    await loginAs('SUPERVISOR')
    await openDay(page, day)

    await chooseAdd(page, '一個時段')
    await expect(panel(page).getByRole('heading', { name: startsWith('新增時段') })).toBeVisible()
    await expect(field(page, '日期')).toHaveValue(day)
    await expect(field(page, '開始')).toHaveValue('10:00')
    await expect(field(page, '結束')).toHaveValue('11:00')
    await expect(panel(page).getByRole('checkbox', { name: startsWith(service.name) })).toBeChecked()

    await panel(page).getByRole('button', { name: '建立時段' }).click()
    await expect(toast(page, new RegExp(`^已新增 ${escapeRegExp(shortDay(day))} 10:00–11:00`))).toBeVisible()
    await expectSlots(db, day, [
      { start: '09:00', end: '10:00' },
      { start: '10:00', end: '11:00' },
    ])
    const created = (await slotsOnDate(db, day))[1]
    expect(created).toMatchObject({ capacity: 3, isOpen: true, serviceIds: [service.serviceId] })
    // 建立後回到這天的清單
    await expect(panel(page).getByRole('heading', { name: startsWith(monthDay(day)) })).toBeVisible()
    await expect(dayRow(page, '10:00', '11:00')).toContainText('剩 3 位')
  })

  test('新增時段（點週檢視的空白時間）：從點的時間開始', async ({ page, db, request, loginAs, claimDays, isMobile }) => {
    test.skip(isMobile, '手機的週檢視要左右捲動，點時間軸只在桌面測')
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    await seedSlot(db, service, day, '09:00', { capacity: 2 })
    await loginAs('SUPERVISOR')
    await openDay(page, day, 'week')

    await clickTime(page, day, '14:00')
    await expect(panel(page).getByRole('heading', { name: startsWith('新增時段') })).toBeVisible()
    await expect(field(page, '日期')).toHaveValue(day)
    await expect(field(page, '開始')).toHaveValue('14:00')
    // 長度沿用前一段（1 小時）
    await expect(field(page, '結束')).toHaveValue('15:00')

    await panel(page).getByRole('button', { name: '建立時段' }).click()
    await expect(toast(page, new RegExp(`^已新增 ${escapeRegExp(shortDay(day))} 14:00–15:00`))).toBeVisible()
    await expectSlots(db, day, [
      { start: '09:00', end: '10:00' },
      { start: '14:00', end: '15:00' },
    ])
    await expect(calendar(page).getByRole('button', { name: startsWith('14:00–15:00') })).toBeVisible()
  })

  test('新增時段：時間重疊時提示，按「改成」移到下一個空檔', async ({ page, db, request, loginAs, claimDays }) => {
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    await seedSlot(db, service, day, '09:00', { capacity: 2 })
    await loginAs('SUPERVISOR')
    // 新增時段的網址（工作區 panel=new，帶開始與結束）
    await page.goto(workspaceUrl({ date: day, panel: 'new', pday: day, start: '09:30', end: '10:30' }))
    await expect(panel(page).getByRole('heading', { name: startsWith('新增時段') })).toBeVisible()
    await expect(field(page, '開始')).toHaveValue('09:30')
    await expect(field(page, '結束')).toHaveValue('10:30')

    const warning = panel(page).getByText(/跟 09:00–10:00 重疊/)
    await expect(warning).toBeVisible()
    await panel(page).getByRole('button', { name: '改成 10:00–11:00' }).click()
    await expect(field(page, '開始')).toHaveValue('10:00')
    await expect(field(page, '結束')).toHaveValue('11:00')
    await expect(warning).toBeHidden()

    // 再改回重疊的時間：開始改了，結束跟著移動、保持長度
    await field(page, '開始').selectOption('09:15')
    await expect(field(page, '結束')).toHaveValue('10:15')
    await expect(warning).toBeVisible()
    await panel(page).getByRole('button', { name: '改成 10:00–11:00' }).click()

    await panel(page).getByRole('button', { name: '建立時段' }).click()
    await expect(toast(page, new RegExp(`^已新增 ${escapeRegExp(shortDay(day))} 10:00–11:00`))).toBeVisible()
    await expectSlots(db, day, [
      { start: '09:00', end: '10:00' },
      { start: '10:00', end: '11:00' },
    ])
  })

  test('快速排一天：依開始、結束、長度與中午休息建立多個時段，可以復原', async ({ page, db, request, loginAs, claimDays }) => {
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    await loginAs('SUPERVISOR')
    await openDay(page, day)
    await expect(panel(page)).toContainText('沒有時段')

    // 沒有時段的日子，「快速排一天」是主要按鈕
    await panel(page).getByRole('button', { name: '快速排一天', exact: true }).click()
    await expect(panel(page).getByRole('heading', { name: startsWith('快速排一天') })).toBeVisible()
    await expect(field(page, '日期')).toHaveValue(day)
    await field(page, '開始').selectOption('09:00')
    await field(page, '結束').selectOption('14:00')
    await field(page, '每段長度').selectOption({ label: '1 小時' })
    const rest = panel(page).getByRole('checkbox', { name: '中午休息' })
    await rest.check()
    await field(page, '休息開始').selectOption('12:00')
    await field(page, '休息結束').selectOption('13:00')
    await field(page, '每段名額').fill('2')
    const serviceBox = panel(page).getByRole('checkbox', { name: startsWith(service.name) })
    await serviceBox.check()

    await expect(panel(page)).toContainText('共 4 段：09:00、10:00、11:00、13:00')
    await panel(page).getByRole('button', { name: '建立 4 個時段' }).click()

    const created = new RegExp(`^已建立 ${escapeRegExp(shortDay(day))} 4 個時段`)
    await expect(toast(page, created)).toBeVisible()
    await holdToast(page, created)
    await expectSlots(db, day, [
      { start: '09:00', end: '10:00' },
      { start: '10:00', end: '11:00' },
      { start: '11:00', end: '12:00' },
      { start: '13:00', end: '14:00' },
    ])
    for (const slot of await slotsOnDate(db, day)) {
      expect(slot.capacity).toBe(2)
      expect(slot.isOpen).toBe(true)
      expect(slot.serviceIds).toContain(service.serviceId)
    }
    await expect(panel(page).getByRole('heading', { name: startsWith(monthDay(day)) })).toBeVisible()
    await expect(dayRow(page, '13:00', '14:00')).toBeVisible()

    // 復原：剛建立的 4 段全部刪除
    await undoFrom(page, created)
    await expectSlots(db, day, [])
    await expect(panel(page)).toContainText('沒有時段')
  })

  test('複製這一天：貼到下週與之後 4 週，服務、名額與說明一起複製', async ({ page, db, request, loginAs, claimDays }) => {
    const service = await enableOnlineBooking(db, request)
    const days = await claimDays({ weeks: 4 })
    const [source, ...targets] = days
    if (!source || targets.length !== 4) throw new Error('沒有取得日期')
    await seedSlot(db, service, source, '09:00', { capacity: 2 })
    await seedSlot(db, service, source, '10:00', { capacity: 3, minutes: 30, internalNote: 'E2E 複製說明' })
    await loginAs('SUPERVISOR')
    await openDay(page, source)

    await panel(page).getByRole('button', { name: '複製這一天' }).click()
    await expect(panel(page).getByRole('heading', { name: startsWith(`複製 ${shortDay(source)}`) })).toBeVisible()
    await expect(panel(page)).toContainText('2 個時段：09:00、10:00')

    const weekday = parts(source).weekday
    await panel(page).getByRole('button', { name: `下週${weekday}` }).click()
    await expect(panel(page)).toContainText('已選 1 天，共 2 個時段')
    // 之後 4 週：下週已選過，合計 4 天
    await panel(page).getByRole('button', { name: `之後 4 週的週${weekday}` }).click()
    await expect(panel(page)).toContainText('已選 4 天，共 8 個時段')

    await panel(page).getByRole('button', { name: '建立 8 個時段' }).click()
    await expect(panel(page).getByRole('heading', { name: '已建立 8 個時段' })).toBeVisible()
    for (const target of targets) {
      await expectSlots(db, target, [
        { start: '09:00', end: '10:00' },
        { start: '10:00', end: '10:30' },
      ])
      const [first, second] = await slotsOnDate(db, target)
      expect(first).toMatchObject({ capacity: 2, isOpen: true, internalNote: null, serviceIds: [service.serviceId] })
      expect(second).toMatchObject({ capacity: 3, isOpen: true, internalNote: 'E2E 複製說明', serviceIds: [service.serviceId] })
    }
    // 來源不變
    expect(await slotsOnDate(db, source)).toHaveLength(2)

    // 標題列的「×」與下方按鈕都叫「完成」，按下方的
    await panel(page).getByRole('button', { name: '完成', exact: true }).last().click()
    await expect(panel(page).getByRole('heading', { name: startsWith(monthDay(source)) })).toBeVisible()
  })

  test('內部行程：建立後，同一段時間不能再建立時段', async ({ page, db, request, unique, loginAs, claimDays, supervisorRequest }) => {
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    const title = unique.name('E2E 道長外出')
    await loginAs('SUPERVISOR')
    await openDay(page, day)

    await chooseAdd(page, '內部行程')
    await expect(panel(page).getByRole('heading', { name: startsWith('新增內部行程') })).toBeVisible()
    await field(page, '標題').fill(title)
    await expect(field(page, '日期')).toHaveValue(day)
    await expect(panel(page).getByRole('checkbox', { name: '整天' })).not.toBeChecked()
    await field(page, '開始').selectOption('13:00')
    await field(page, '結束').selectOption('15:00')
    await field(page, '備註').fill('E2E：下午不開放')
    await panel(page).getByRole('button', { name: '建立', exact: true }).click()

    await expect(toast(page, new RegExp(`^已新增內部行程「${escapeRegExp(title)}」`))).toBeVisible()
    await expect
      .poll(async () => (await internalSchedulesOnDate(db, day)).map(({ title: t, allDay, start, end, note }) => ({ t, allDay, start, end, note })))
      .toEqual([{ t: title, allDay: false, start: '13:00', end: '15:00', note: 'E2E：下午不開放' }])
    // 回到這天的清單，行程列在上面
    await expect(panel(page).getByRole('heading', { name: startsWith(monthDay(day)) })).toBeVisible()
    // 行程按鈕的名稱前面有讀屏用的「內部行程：」
    await expect(panel(page).getByRole('button', { name: new RegExp(`^內部行程：${escapeRegExp(title)}`) })).toContainText('13:00–15:00')

    // 在行程時間內新增時段：被擋下，顯示是哪個行程
    await chooseAdd(page, '一個時段')
    await expect(panel(page).getByRole('heading', { name: startsWith('新增時段') })).toBeVisible()
    await field(page, '開始').selectOption('13:30')
    await field(page, '結束').selectOption('14:30')
    await ensureServiceChecked(page)
    // 已知重疊：直接說明是哪個行程，建立按鈕停用
    await expect(panel(page).getByText(`跟內部行程重疊：${title} 13:00–15:00`)).toBeVisible()
    await expect(panel(page).getByRole('button', { name: '建立時段' })).toBeDisabled()
    await expect(panel(page).getByRole('heading', { name: startsWith('新增時段') })).toBeVisible()
    // 畫面上的「改成」建議避開行程
    await expect(panel(page).getByRole('button', { name: '改成 15:00–16:00' })).toBeVisible()

    // 不經畫面直接呼叫 API 也會被擋下（409 SLOT_BLOCKED）
    const response = await sendMutation(supervisorRequest, 'POST', endpoint('POST', ['/api/v1/admin/slots']), {
      date: day,
      startTime: '14:00',
      endTime: '16:00',
      capacity: 1,
      serviceIds: [service.serviceId],
    })
    expect(response.status()).toBe(409)
    const body = await readJson(response)
    expect(errorCode(body)).toBe('SLOT_BLOCKED')
    expect(readPath(body, 'error.message')).toBe(`這段時間有內部行程：${title} 13:00–15:00`)
    expect(await slotsOnDate(db, day)).toEqual([])
  })

  test('刪除時段：沒有預約紀錄的可以刪除（可復原），有紀錄的不能刪除', async ({ page, db, request, unique, loginAs, claimDays }) => {
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    const free = await seedSlot(db, service, day, '09:00', { capacity: 2 })
    const booked = await seedSlot(db, service, day, '10:00', { capacity: 2 })
    await insertPendingAppointment(db, {
      service,
      slot: booked,
      applicant: { name: unique.name('有預約紀錄'), phone: randomMobile() },
      createdAt: new Date(),
    })
    await loginAs('SUPERVISOR')

    // 時段編輯（網址 panel=slot）
    await page.goto(workspaceUrl({ date: day, panel: 'slot', pday: day, slot: free.id }))
    await expect(panel(page).getByRole('heading', { name: startsWith('09:00–10:00') })).toBeVisible()
    await panel(page).getByRole('button', { name: '刪除', exact: true }).click()
    const dialog = openDialog(page, '刪除這個時段？')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: '刪除', exact: true }).click()
    await expect(dialog).toBeHidden()

    const deleted = new RegExp(`^已刪除 ${escapeRegExp(shortDay(day))} 09:00–10:00`)
    await expect(toast(page, deleted)).toBeVisible()
    await holdToast(page, deleted)
    await expectSlots(db, day, [{ start: '10:00', end: '11:00' }])
    await expect(panel(page).getByRole('heading', { name: startsWith(monthDay(day)) })).toBeVisible()
    await expect(dayRow(page, '09:00', '10:00')).toHaveCount(0)

    // 復原：以相同設定重新建立
    await undoFrom(page, deleted)
    await expectSlots(db, day, [
      { start: '09:00', end: '10:00' },
      { start: '10:00', end: '11:00' },
    ])
    expect((await slotsOnDate(db, day))[0]).toMatchObject({ capacity: 2, serviceIds: [service.serviceId] })

    // 有預約紀錄的時段：沒有刪除按鈕
    await page.goto(workspaceUrl({ date: day, panel: 'slot', pday: day, slot: booked.id }))
    await expect(panel(page).getByRole('heading', { name: startsWith('10:00–11:00') })).toBeVisible()
    await expect(panel(page).getByText('有過預約紀錄，不能刪除')).toBeVisible()
    await expect(panel(page).getByRole('button', { name: '刪除', exact: true })).toHaveCount(0)
  })

  test('手機：預設日檢視，點時段從下方滑出編輯區，關閉後收起', async ({ page, db, request, loginAs, claimDays, isMobile }) => {
    test.skip(!isMobile, '下方滑出的編輯區只在窄螢幕')
    const service = await enableOnlineBooking(db, request)
    const [day] = await claimDays()
    if (!day) throw new Error('沒有取得日期')
    await seedSlot(db, service, day, '09:00', { capacity: 2 })
    await loginAs('SUPERVISOR')

    await page.goto(workspaceUrl({ date: day }))
    await expect(viewButton(page, '日')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('heading', { name: `${day.slice(0, 4)} 年 ${parts(day).month} 月 ${parts(day).day} 日（${parts(day).weekday}）` })).toBeVisible()
    // 還沒選任何東西：編輯區收起
    await expectSheetClosed(page)

    await calendar(page).getByRole('button', { name: startsWith('09:00–10:00') }).click()
    const sheet = panel(page)
    await expect(sheet.getByRole('heading', { name: startsWith('09:00–10:00') })).toBeVisible()
    // 貼齊畫面下緣、不超過畫面高度
    await expect.poll(async () => sheetPlacement(page, sheet)).toEqual({ bottomAligned: true, withinViewport: true })

    // 編輯區內可直接操作：改名額後儲存
    await sheet.getByRole('button', { name: '名額加一' }).click()
    await expect(field(page, '名額')).toHaveValue('3')
    await sheet.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(toast(page, new RegExp(`^已儲存 ${escapeRegExp(shortDay(day))} 09:00–10:00`))).toBeVisible()
    await expect.poll(async () => (await slotsOnDate(db, day))[0]?.capacity).toBe(3)

    // 回到這天的清單後關閉：編輯區收起
    await expect(sheet.getByRole('heading', { name: startsWith(monthDay(day)) })).toBeVisible()
    await sheet.getByRole('button', { name: '關閉編輯區' }).click()
    await expectSheetClosed(page)
  })
})

// ── 小工具 ───────────────────────────────────────────────────

/** 新增時段表單：至少勾一項服務（沒有前一段可沿用時預設可能是空的） */
async function ensureServiceChecked(page: Page): Promise<void> {
  const boxes = panel(page).getByRole('group', { name: '服務', exact: true }).getByRole('checkbox')
  await expect(boxes.first()).toBeVisible()
  const count = await boxes.count()
  for (let i = 0; i < count; i++) if (await boxes.nth(i).isChecked()) return
  await boxes.first().check()
}

/** 日期全名：2026年12月17日（四）（lib/date formatDate；週／日檢視每天一欄的名稱） */
function fullDate(date: string): string {
  const { month, day, weekday } = parts(date)
  return `${date.slice(0, 4)}年${month}月${day}日（${weekday}）`
}

/**
 * 週／日檢視：在某天的時間軸上點某個整點（左側時間刻度「HH:00」的高度往下幾像素）。
 * 時間軸每天一欄（TimeGridView：role=group，名稱是日期全名），刻度在 [data-hours] 裡。
 */
async function clickTime(page: Page, date: string, clock: string): Promise<void> {
  const column = calendar(page).getByRole('group', { name: fullDate(date), exact: true })
  const label = calendar(page).locator('[data-hours] span').filter({ hasText: new RegExp(`^${clock}$`) })
  await column.scrollIntoViewIfNeeded()
  const columnBox = await column.boundingBox()
  const labelBox = await label.boundingBox()
  if (!columnBox || !labelBox) throw new Error(`找不到 ${date} 的時間軸或 ${clock} 刻度`)
  await column.click({ position: { x: columnBox.width / 2, y: labelBox.y - columnBox.y + 4 } })
}

/** 手機：沒有面板時編輯區移到畫面外且不可操作（inert） */
async function expectSheetClosed(page: Page): Promise<void> {
  const aside = page.locator('aside[aria-label="時段編輯區"]')
  await expect(aside).toHaveAttribute('inert')
  await expect(aside).not.toBeInViewport()
}

async function sheetPlacement(page: Page, sheet: Locator): Promise<{ bottomAligned: boolean; withinViewport: boolean }> {
  const box = await sheet.boundingBox()
  const viewport = page.viewportSize()
  if (!box || !viewport) return { bottomAligned: false, withinViewport: false }
  return {
    bottomAligned: Math.abs(box.y + box.height - viewport.height) <= 2,
    withinViewport: box.y >= 0 && box.height < viewport.height,
  }
}
