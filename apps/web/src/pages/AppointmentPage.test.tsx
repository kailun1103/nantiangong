// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import type { components } from '@nantiangong/contracts'
import { toBookableServices } from '../components/appointment/api'
import { combineDateTime } from '../lib/date'
import { stubFetch, type FetchStub } from '../test-support/fetch'
import { apiErrorResponse, deferred, jsonResponse } from '../test-support/fixtures'
import { renderWithProviders } from '../test-support/render'
import AppointmentPage from './AppointmentPage'

/*
 * 線上預約整段流程：以 fetch 替身模擬公開 API（服務、時段、CSRF、建立申請），
 * 驗證畫面上的步驟切換、欄位驗證、送出內容與失敗處理。
 */

type Schemas = components['schemas']

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

function serviceDto(id: string, slug: string, name: string, booking: Partial<Schemas['PublicServiceBookingDto']> = {}): Schemas['PublicServiceSummaryDto'] {
  return {
    id: `content-${id}`,
    slug,
    name,
    mark: name.slice(0, 1),
    tagline: '',
    image: null,
    sortOrder: 1,
    booking: { serviceId: id, enabled: true, specialDateOnly: false, allowMultiSlot: false, ...booking },
  }
}

function slotDto(id: string, date: string, start: string, status: Schemas['PublicSlotStatus'] = 'AVAILABLE', remaining = 2): Schemas['PublicSlotDto'] {
  const startsAt = combineDateTime(date, start)
  const endsAt = new Date(startsAt.getTime() + 60 * 60_000)
  const endHour = String(Number(start.slice(0, 2)) + 1).padStart(2, '0')
  return {
    id,
    date,
    startTime: start,
    endTime: `${endHour}:${start.slice(3)}`,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    remaining: status === 'AVAILABLE' ? remaining : 0,
    status,
  }
}

interface ApiState {
  services: Schemas['PublicServiceSummaryDto'][]
  slots: Record<string, Schemas['PublicSlotDto'][]>
  /** 服務清單的回應；未設定時回傳 services */
  servicesResponse?: () => Response
  /** POST /appointments 的回應；未設定時成功建立 */
  create?: (body: Schemas['CreateAppointmentDto']) => Response | Promise<Response>
}

let state: ApiState
let api: FetchStub

function receiptFor(body: Schemas['CreateAppointmentDto']): Schemas['AppointmentReceiptDto'] {
  const service = state.services.find((s) => s.booking.serviceId === body.serviceId)
  const slots = state.slots[body.serviceId] ?? []
  const index = slots.findIndex((s) => s.id === body.slotId)
  const first = slots[index]
  const last = slots[index + (body.slotCount ?? 1) - 1]
  return {
    reference: 'NTG-TEST-0001',
    status: 'PENDING',
    serviceName: service?.name ?? '',
    date: first.date,
    startTime: first.startTime,
    endTime: last.endTime,
    startsAt: first.startsAt,
    endsAt: last.endsAt,
  }
}

beforeEach(() => {
  state = {
    services: [
      serviceDto('svc-1', 'buyun', '補運祭改'),
      serviceDto('svc-2', 'mingpan', '命盤論事', { allowMultiSlot: true }),
      serviceDto('svc-off', 'closed-service', '暫停服務', { enabled: false }),
    ],
    slots: {
      'svc-1': [
        slotDto('a-20-10', '2026-12-20', '10:00'),
        slotDto('a-20-11', '2026-12-20', '11:00', 'FULL'),
        slotDto('a-21-14', '2026-12-21', '14:00'),
      ],
      'svc-2': [
        slotDto('b-20-10', '2026-12-20', '10:00'),
        slotDto('b-20-11', '2026-12-20', '11:00'),
        slotDto('b-20-12', '2026-12-20', '12:00', 'CLOSED'),
      ],
    },
  }
  api = stubFetch(async (request, url) => {
    if (url.pathname === '/api/v1/public/services') return state.servicesResponse?.() ?? jsonResponse({ data: state.services })
    if (url.pathname === '/api/v1/slots') {
      const serviceId = url.searchParams.get('serviceId') ?? ''
      return jsonResponse({ data: { serviceId, slots: state.slots[serviceId] ?? [] } })
    }
    if (url.pathname === '/api/v1/auth/csrf') return jsonResponse({ data: { token: 'csrf-test' } })
    if (url.pathname === '/api/v1/appointments' && request.method === 'POST') {
      const body = (await request.json()) as Schemas['CreateAppointmentDto']
      return state.create ? state.create(body) : jsonResponse({ data: receiptFor(body) }, 201)
    }
    return apiErrorResponse(404, 'NOT_FOUND', '找不到')
  })
})

function renderPage(search = '', options: { ssrServices?: boolean } = {}) {
  const ssr = options.ssrServices ?? true
  return renderWithProviders(AppointmentPage, {
    path: '/appointment',
    initialEntry: `/appointment${search}`,
    loader: () => ({ services: ssr ? toBookableServices(state.services) : null }),
    admin: null,
  })
}

const nextButton = () => screen.getByRole('button', { name: '下一步' })
const stepHeading = (name: string) => screen.findByRole('heading', { name, level: 2 })
const field = (name: RegExp) => screen.getByRole('textbox', { name }) as HTMLInputElement

type User = ReturnType<typeof renderPage>['user']

/** 從第一步選服務，走到日期時段步驟 */
async function toDateStep(user: User, service = /補運祭改/) {
  await user.click(await screen.findByRole('radio', { name: service }))
  await user.click(nextButton())
  await stepHeading('選擇日期與時段')
}

async function pickFirstSlot(user: User) {
  await user.click(await screen.findByRole('radio', { name: /2026年12月20日/ }))
  await user.click(screen.getByRole('radio', { name: /^10:00 到 11:00/ }))
}

async function toContactStep(user: User) {
  await toDateStep(user)
  await pickFirstSlot(user)
  await user.click(nextButton())
  await stepHeading('聯絡資料')
}

async function toReviewStep(user: User, contact = { name: '王小明', phone: '0912345678' }) {
  await toContactStep(user)
  await user.type(field(/姓名/), contact.name)
  await user.type(field(/聯絡電話/), contact.phone)
  await user.click(nextButton())
  await stepHeading('確認資料')
}

/** 換步驟後焦點在該步驟的標題（h2，可用程式聚焦但不在 Tab 順序裡），螢幕閱讀器會念出新步驟的標題 */
async function expectFocusedHeading(name: string) {
  const heading = await stepHeading(name)
  await waitFor(() => expect(document.activeElement).toBe(heading))
  expect(heading.getAttribute('tabindex')).toBe('-1')
}

async function postedBodies(): Promise<Schemas['CreateAppointmentDto'][]> {
  return Promise.all(api.find('POST', '/api/v1/appointments').map((r) => r.clone().json() as Promise<Schemas['CreateAppointmentDto']>))
}

describe('線上預約流程', () => {
  it('四個步驟走完並送出：送出內容正規化，成功後只留申請編號與摘要、不保留個資', async () => {
    const { user } = renderPage('?service=buyun')

    // 第一步：由服務頁帶入的服務已預選
    expect(await screen.findByText('已依您剛才瀏覽的服務預先選好，可以直接下一步或改選。')).toBeTruthy()
    expect((screen.getByRole('radio', { name: /補運祭改/ }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole('form', { name: '線上預約，第 1 步：選擇服務' })).toBeTruthy()

    await user.click(nextButton())
    await stepHeading('選擇日期與時段')
    expect(screen.getByRole('form', { name: '線上預約，第 2 步：日期時段' })).toBeTruthy()
    const steps = within(screen.getByRole('list', { name: '預約步驟' })).getAllByRole('listitem')
    expect(steps[1].getAttribute('aria-current')).toBe('step')

    await pickFirstSlot(user)
    await user.click(nextButton())
    await stepHeading('聯絡資料')

    await user.type(field(/姓名/), '  王小明 ')
    await user.type(field(/聯絡電話/), '0912 345-678')
    await user.type(field(/LINE ID/), 'wang_line')
    await user.type(field(/備註/), '第一次預約')
    await user.click(nextButton())
    await stepHeading('確認資料')

    const review = Object.fromEntries(screen.getAllByRole('term').map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]))
    expect(review).toMatchObject({ 服務: '補運祭改', 日期: '2026年12月20日（日）', 時段: '10:00–11:00', 姓名: '王小明', 電話: '0912-345-678' })

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    expect(await screen.findByRole('heading', { name: '待宮方確認' })).toBeTruthy()
    expect(screen.getByText('NTG-TEST-0001')).toBeTruthy()

    const posts = api.find('POST', '/api/v1/appointments')
    expect(posts).toHaveLength(1)
    expect(await posts[0].clone().json()).toEqual({
      serviceId: 'svc-1',
      slotId: 'a-20-10',
      participantName: '王小明',
      phone: '0912345678',
      lineId: 'wang_line',
      note: '第一次預約',
    })
    expect(posts[0].headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/)
    expect(posts[0].headers.get('X-CSRF-Token')).toBe('csrf-test')

    // 成功畫面不再顯示申請人的個人資料，也沒有寫入瀏覽器儲存空間
    expect(document.body.textContent).not.toContain('王小明')
    expect(document.body.textContent).not.toContain('0912')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it('選填欄位空白時不送出，送出前會再次確認服務與時段', async () => {
    const { user } = renderPage()
    await toReviewStep(user)
    const before = api.find('GET', '/api/v1/slots').length
    await user.click(screen.getByRole('button', { name: '送出申請' }))
    await screen.findByRole('heading', { name: '待宮方確認' })
    expect(await postedBodies()).toEqual([{ serviceId: 'svc-1', slotId: 'a-20-10', participantName: '王小明', phone: '0912345678' }])
    expect(api.find('GET', '/api/v1/slots').length).toBeGreaterThan(before)
  })

  it('沒選服務按下一步：顯示錯誤並把焦點移到第一個服務選項', async () => {
    const { user } = renderPage()
    await screen.findByRole('radio', { name: /補運祭改/ })
    await user.click(nextButton())
    const group = await screen.findByRole('group', { name: '選擇服務項目' })
    await waitFor(() => expect(document.getElementById('err-service')?.textContent).toBe('請選擇服務項目'))
    expect(group.getAttribute('aria-describedby')).toBe('err-service')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('radio', { name: /補運祭改/ })))
    expect(screen.getByRole('form', { name: '線上預約，第 1 步：選擇服務' })).toBeTruthy()
  })

  it('沒選日期與時段按下一步：兩個欄位都提示，停留在同一步', async () => {
    const { user } = renderPage()
    await toDateStep(user)
    await screen.findByRole('radio', { name: /2026年12月20日/ })
    await user.click(nextButton())
    await waitFor(() => expect(document.getElementById('err-date')?.textContent).toBe('請選擇預約日期'))
    expect(document.getElementById('err-time')?.textContent).toBe('選好日期後，請再選擇時段')
    expect(screen.getByRole('heading', { name: '選擇日期與時段' })).toBeTruthy()
  })

  it('聯絡資料：必填與電話格式錯誤顯示在欄位旁並聚焦第一個錯誤；修改後錯誤消失', async () => {
    const { user } = renderPage()
    await toContactStep(user)

    await user.click(nextButton())
    await waitFor(() => expect(document.getElementById('err-name')?.textContent).toBe('請填寫姓名'))
    expect(document.getElementById('err-phone')?.textContent).toBe('請填寫聯絡電話')
    await waitFor(() => expect(document.activeElement).toBe(field(/姓名/)))
    expect(field(/姓名/).getAttribute('aria-invalid')).toBe('true')

    await user.type(field(/姓名/), '王小明')
    expect(document.getElementById('err-name')).toBeNull()
    await user.type(field(/聯絡電話/), '12345')
    await user.click(nextButton())
    await waitFor(() => expect(document.getElementById('err-phone')?.textContent).toBe('電話格式不正確，例如 0912-345-678 或 02-2345-6789'))
    await waitFor(() => expect(document.activeElement).toBe(field(/聯絡電話/)))

    await user.clear(field(/聯絡電話/))
    expect(document.getElementById('err-phone')).toBeNull()
    await user.type(field(/聯絡電話/), '(02) 2345-6789')
    await user.click(nextButton())
    await stepHeading('確認資料')
    const phone = screen.getAllByRole('term').find((dt) => dt.textContent === '電話')
    expect(phone?.nextElementSibling?.textContent).toBe('02-2345-6789')
  })

  it('上一步與「修改」都保留已填的資料', async () => {
    const { user } = renderPage()
    await toContactStep(user)
    await user.type(field(/姓名/), '王小明')
    await user.type(field(/聯絡電話/), '0912345678')

    await user.click(screen.getByRole('button', { name: '上一步' }))
    await stepHeading('選擇日期與時段')
    expect((screen.getByRole('radio', { name: /2026年12月20日/ }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('radio', { name: /^10:00 到 11:00/ }) as HTMLInputElement).checked).toBe(true)

    await user.click(nextButton())
    await stepHeading('聯絡資料')
    expect(field(/姓名/).value).toBe('王小明')
    expect(field(/聯絡電話/).value).toBe('0912345678')

    await user.click(nextButton())
    await stepHeading('確認資料')
    await user.click(screen.getByRole('button', { name: /^修改\s*聯絡資料$/ }))
    await stepHeading('聯絡資料')
    expect(field(/姓名/).value).toBe('王小明')
  })

  it('可連續預約的服務：送出內容帶 slotCount，成功畫面顯示整段時間', async () => {
    const { user } = renderPage()
    await toDateStep(user, /命盤論事/)
    await user.click(await screen.findByRole('radio', { name: /2026年12月20日/ }))
    await user.click(screen.getByRole('radio', { name: /^10:00 到 11:00/ }))
    await user.click(screen.getByRole('radio', { name: '2 小時（到 12:00）' }))
    await user.click(nextButton())
    await stepHeading('聯絡資料')
    await user.type(field(/姓名/), '陳大文')
    await user.type(field(/聯絡電話/), '0987654321')
    await user.click(nextButton())
    await stepHeading('確認資料')
    const time = screen.getAllByRole('term').find((dt) => dt.textContent === '時段')
    expect(time?.nextElementSibling?.textContent).toBe('10:00–12:00（共 2 小時）')

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    await screen.findByRole('heading', { name: '待宮方確認' })
    expect(await postedBodies()).toEqual([{ serviceId: 'svc-2', slotId: 'b-20-10', slotCount: 2, participantName: '陳大文', phone: '0987654321' }])
    const doneTime = screen.getAllByRole('term').find((dt) => dt.textContent === '時段')
    expect(doneTime?.nextElementSibling?.textContent).toBe('10:00–12:00（共 2 小時）')
  })
})

describe('換步驟時的焦點', () => {
  it('下一步、上一步與「修改」都把焦點移到該步驟的標題；剛進入頁面時不搶焦點', async () => {
    const { user } = renderPage()
    const firstService = await screen.findByRole('radio', { name: /補運祭改/ })
    expect(document.activeElement).toBe(document.body)

    await user.click(firstService)
    await user.click(nextButton())
    await expectFocusedHeading('選擇日期與時段')

    await pickFirstSlot(user)
    await user.click(nextButton())
    await expectFocusedHeading('聯絡資料')

    await user.type(field(/姓名/), '王小明')
    await user.type(field(/聯絡電話/), '0912345678')
    await user.click(nextButton())
    await expectFocusedHeading('確認資料')

    await user.click(screen.getByRole('button', { name: /^修改\s*服務項目$/ }))
    await expectFocusedHeading('選擇服務項目')

    await user.click(nextButton())
    await expectFocusedHeading('選擇日期與時段')
    await user.click(screen.getByRole('button', { name: '上一步' }))
    await expectFocusedHeading('選擇服務項目')
    // 換步驟不影響已選的服務
    expect((screen.getByRole('radio', { name: /補運祭改/ }) as HTMLInputElement).checked).toBe(true)
  })

  it('送出成功後焦點移到「待宮方確認」標題；按「再申請一筆預約」回到第一步的標題', async () => {
    const { user } = renderPage()
    await toReviewStep(user)
    await user.click(screen.getByRole('button', { name: '送出申請' }))

    const done = await screen.findByRole('heading', { name: '待宮方確認', level: 2 })
    await waitFor(() => expect(document.activeElement).toBe(done))
    expect(done.getAttribute('tabindex')).toBe('-1')

    await user.click(screen.getByRole('button', { name: '再申請一筆預約' }))
    await expectFocusedHeading('選擇服務項目')
  })

  it('送出時伺服器回報欄位錯誤：帶回該步驟後，焦點仍落在第一個錯誤欄位（不被標題搶走）', async () => {
    state.create = () => apiErrorResponse(400, 'VALIDATION_ERROR', '資料有誤', { participantName: ['姓名含有無法受理的字元'] })
    const { user } = renderPage()
    await toReviewStep(user)

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    await stepHeading('聯絡資料')
    await waitFor(() => expect(document.getElementById('err-name')?.textContent).toBe('姓名含有無法受理的字元'))
    await waitFor(() => expect(document.activeElement).toBe(field(/姓名/)))
    // 稍後也不會被換步驟的標題聚焦蓋掉
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(document.activeElement).toBe(field(/姓名/))
  })
})

describe('線上預約的錯誤處理', () => {
  it('送出中鎖定送出與修改按鈕，只送出一次', async () => {
    const pending = deferred<Response>()
    state.create = () => pending.promise
    const { user } = renderPage()
    await toReviewStep(user)

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    const busy = await screen.findByRole('button', { name: /送出中…/ })
    expect(busy.hasAttribute('disabled')).toBe(true)
    expect(busy.getAttribute('aria-busy')).toBe('true')
    expect(screen.getAllByRole('button', { name: /^修改/ }).every((b) => b.hasAttribute('disabled'))).toBe(true)
    expect(screen.getByRole('button', { name: '上一步' }).hasAttribute('disabled')).toBe(true)
    await user.click(busy)

    pending.resolve(jsonResponse({ data: receiptFor({ serviceId: 'svc-1', slotId: 'a-20-10', participantName: '王小明', phone: '0912345678' }) }, 201))
    await screen.findByRole('heading', { name: '待宮方確認' })
    expect(api.find('POST', '/api/v1/appointments')).toHaveLength(1)
  })

  it('網路中斷：保留資料並提示重送；重送沿用同一個 Idempotency-Key', async () => {
    let attempts = 0
    state.create = (body) => {
      attempts += 1
      if (attempts === 1) throw new TypeError('Failed to fetch')
      return jsonResponse({ data: receiptFor(body) }, 201)
    }
    const { user } = renderPage()
    await toReviewStep(user)

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('網路連線中斷，申請可能尚未送達。資料仍保留在畫面上')
    expect(alert.textContent).toContain('若多次失敗，請改以 LINE 或電話聯繫本宮。')
    await waitFor(() => expect(document.activeElement).toBe(alert))
    // 仍在確認步驟，資料沒有被清除
    expect(screen.getByRole('heading', { name: '確認資料' })).toBeTruthy()
    expect(screen.getByText('王小明')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    await screen.findByRole('heading', { name: '待宮方確認' })
    const posts = api.find('POST', '/api/v1/appointments')
    expect(posts).toHaveLength(2)
    expect(posts[1].headers.get('Idempotency-Key')).toBe(posts[0].headers.get('Idempotency-Key'))
  })

  it('伺服器回報名額已滿：帶回時段步驟並清除所選時段，聯絡資料保留', async () => {
    state.create = () => {
      // 另一位申請人剛搶到最後名額
      state.slots['svc-1'][0] = slotDto('a-20-10', '2026-12-20', '10:00', 'FULL')
      return apiErrorResponse(409, 'SLOT_FULL', '名額已滿')
    }
    const { user } = renderPage()
    await toReviewStep(user)

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    await stepHeading('選擇日期與時段')
    await waitFor(() =>
      expect(document.getElementById('err-time')?.textContent).toBe('您選的時段剛剛被預約了，請改選其他時段；聯絡資料已為您保留。'),
    )
    await waitFor(() => expect(screen.getByRole('radio', { name: /^10:00 到 11:00，已預約/ }).hasAttribute('disabled')).toBe(true))
    expect(screen.queryAllByRole('radio', { name: /^\d{2}:\d{2} 到/ }).some((r) => (r as HTMLInputElement).checked)).toBe(false)

    await user.click(screen.getByRole('radio', { name: /2026年12月21日/ }))
    await user.click(screen.getByRole('radio', { name: /^14:00 到 15:00/ }))
    await user.click(nextButton())
    await stepHeading('聯絡資料')
    expect(field(/姓名/).value).toBe('王小明')
    expect(field(/聯絡電話/).value).toBe('0912345678')
  })

  it('送出前重新檢查發現時段已被預約：不送出，帶回時段步驟說明原因', async () => {
    const { user } = renderPage()
    await toReviewStep(user)
    state.slots['svc-1'][0] = slotDto('a-20-10', '2026-12-20', '10:00', 'FULL')

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    await stepHeading('選擇日期與時段')
    await waitFor(() => expect(document.getElementById('err-time')?.textContent).toBe('這個時段剛剛被預約了，請改選其他時段'))
    expect(api.find('POST', '/api/v1/appointments')).toHaveLength(0)
  })

  it('伺服器回傳欄位錯誤：帶回該欄位所在的步驟並顯示訊息', async () => {
    state.create = () => apiErrorResponse(400, 'VALIDATION_ERROR', '資料有誤', { phone: ['這支電話目前無法受理'] })
    const { user } = renderPage()
    await toReviewStep(user)

    await user.click(screen.getByRole('button', { name: '送出申請' }))
    await stepHeading('聯絡資料')
    await waitFor(() => expect(document.getElementById('err-phone')?.textContent).toBe('這支電話目前無法受理'))
    await waitFor(() => expect(document.activeElement).toBe(field(/聯絡電話/)))
  })

  it('服務清單取得失敗：顯示原因與「重新載入」，不顯示下一步；重新載入成功後可選服務', async () => {
    let fail = true
    state.servicesResponse = () => (fail ? apiErrorResponse(503, 'HTTP_503', '系統暫時無法處理，請稍後再試。') : jsonResponse({ data: state.services }))
    const { user } = renderPage('', { ssrServices: false })

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('暫時無法取得服務項目。系統暫時無法處理，請稍後再試。')
    expect(screen.queryByRole('button', { name: '下一步' })).toBeNull()

    fail = false
    await user.click(within(alert).getByRole('button', { name: '重新載入' }))
    expect(await screen.findByRole('radio', { name: /補運祭改/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: '下一步' })).toBeTruthy()
    // 未開放預約的服務不列出
    expect(screen.queryByRole('radio', { name: /暫停服務/ })).toBeNull()
  })

  it('從未開放預約的服務頁進入：提示改選或聯絡，不預選任何服務', async () => {
    renderPage('?service=closed-service')
    expect(await screen.findByText('您剛才瀏覽的服務目前未開放線上預約，可改選其他服務，或透過 LINE、電話詢問。')).toBeTruthy()
    expect(screen.getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false)
  })
})
