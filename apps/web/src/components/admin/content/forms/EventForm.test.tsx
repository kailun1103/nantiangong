// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, within } from '@testing-library/react'
import { renderWithProviders } from '../../../../test-support/render'
import type { ContentEntryView } from '../model/entry'
import type { EditorValue, EventPayload } from '../model/payloads'
import EventForm from './EventForm'

/*
 * 長文編輯器（Tiptap／ProseMirror，延遲載入）與選圖器（媒體庫查詢）以簡單的替身取代：
 * 這裡驗證活動表單本身的欄位、時間規則與整日活動切換；那兩個欄位另有各自的測試與 E2E。
 */
vi.mock('../fields/RichTextField', () => ({
  default: ({ label, error }: { label: string; error?: string }) => (
    <div data-testid="rich-text">
      {label}
      {error && <p>{error}</p>}
    </div>
  ),
}))
vi.mock('../fields/ContentMediaPicker', () => ({
  default: ({ label }: { label: string }) => <div data-testid="media-picker">{label}</div>,
}))

afterEach(cleanup)

const PAYLOAD: EventPayload = {
  kind: 'EVENT',
  title: '中元普度',
  date: '2026-08-27',
  startTime: null,
  endTime: null,
  location: '本宮',
  summary: '農曆七月普度法會',
  description: null,
  registration: '',
  registrationLink: null,
  cover: null,
  isDemo: false,
  sortOrder: 0,
  seo: { title: '', description: '', ogImage: null },
}

const ENTRY = {
  id: 'evt-1',
  kind: 'events',
  slug: 'zhongyuan-2026',
  slugEditable: true,
  singleton: false,
  title: '中元普度',
  draft: PAYLOAD,
  draftVersion: 1,
  publishedPayload: null,
  publishedRevisionId: null,
  status: { published: false, everPublished: false, archived: false, hasUnpublishedChanges: true, review: 'none' },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  updatedByName: null,
  booking: null,
} satisfies ContentEntryView<EventPayload>

interface Options {
  payload?: Partial<EventPayload>
  errors?: Record<string, string>
  readOnly?: boolean
  slugEditable?: boolean
}

function renderForm(options: Options = {}) {
  const changes: EditorValue<EventPayload>[] = []
  function Harness() {
    const [value, setValue] = useState<EditorValue<EventPayload>>({ slug: ENTRY.slug, payload: { ...PAYLOAD, ...options.payload } })
    return (
      <EventForm
        value={value}
        onChange={(next) => {
          changes.push(next)
          setValue(next)
        }}
        errors={options.errors ?? {}}
        entry={{ ...ENTRY, slugEditable: options.slugEditable ?? true }}
        readOnly={options.readOnly ?? false}
      />
    )
  }
  const result = renderWithProviders(<Harness />)
  return { ...result, changes, last: () => changes[changes.length - 1]?.payload }
}

const allDay = () => screen.getByRole('checkbox', { name: /整日活動/ }) as HTMLInputElement
const startField = () => screen.getByRole('combobox', { name: /開始時間/ }) as HTMLInputElement
const endField = () => screen.getByRole('combobox', { name: /結束時間/ }) as HTMLInputElement

describe('EventForm 基本欄位', () => {
  it('必填欄位標示 aria-required，字數提示依上限顯示', () => {
    renderForm()
    for (const name of [/^標題/, /^日期/, /^地點/, /^摘要/]) {
      expect(screen.getByLabelText(name).getAttribute('aria-required')).toBe('true')
    }
    expect(screen.getByLabelText(/^報名說明/).hasAttribute('aria-required')).toBe(false)
    expect(screen.getByText('4／120')).toBeTruthy()
    expect(screen.getByText('8／240')).toBeTruthy()
  })

  it('輸入標題時回傳完整的活動內容（其他欄位不變）', async () => {
    const { user, last } = renderForm()
    await user.type(screen.getByLabelText(/^標題/), '法會')
    expect(last()).toEqual({ ...PAYLOAD, title: '中元普度法會' })
  })

  it('清空日期時存成 null（不是空字串）', async () => {
    const { user, last } = renderForm()
    await user.clear(screen.getByLabelText(/^日期/))
    expect(last()?.date).toBeNull()
  })

  it('伺服器回傳的欄位錯誤顯示在對應欄位（含 payload 內的巢狀路徑）', () => {
    renderForm({ errors: { title: '請填寫標題', 'registrationLink.href': '連結格式不正確', description: '請填寫活動說明' } })
    const title = screen.getByLabelText(/^標題/)
    expect(title.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(title.getAttribute('aria-describedby')?.split(' ')[0] ?? '')?.textContent).toBe('請填寫標題')
    expect(screen.getByTestId('rich-text').textContent).toContain('請填寫活動說明')
  })

  it('建立活動不會自動開放預約，提供前往時段設定的連結', () => {
    renderForm()
    expect(screen.getByRole('link', { name: '時段設定' }).getAttribute('href')).toBe('/admin/slots')
  })

  it('從未發布可修改網址代稱；發布過後代稱固定並說明原因', () => {
    renderForm()
    expect((screen.getByLabelText(/網址代稱/) as HTMLInputElement).readOnly).toBe(false)
    cleanup()
    renderForm({ slugEditable: false })
    const slug = screen.getByLabelText(/網址代稱/) as HTMLInputElement
    expect(slug.readOnly).toBe(true)
    expect(screen.getByText(/已發布過，網址固定為/).textContent).toContain('/events/zhongyuan-2026')
  })

  it('唯讀（已封存）時欄位不能修改，勾選框停用', () => {
    renderForm({ readOnly: true })
    expect((screen.getByLabelText(/^標題/) as HTMLInputElement).readOnly).toBe(true)
    expect((screen.getByLabelText(/^摘要/) as HTMLTextAreaElement).readOnly).toBe(true)
    expect(allDay().disabled).toBe(true)
    expect((screen.getByRole('checkbox', { name: /示範內容/ }) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '加入報名連結' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('EventForm 時間與整日活動', () => {
  it('沒有開始與結束時間時視為整日活動，不顯示時間欄位', () => {
    renderForm()
    expect(allDay().checked).toBe(true)
    expect(screen.queryByRole('combobox', { name: /開始時間/ })).toBeNull()
    expect(screen.queryByRole('combobox', { name: /結束時間/ })).toBeNull()
  })

  it('取消勾選整日活動後顯示時間欄位（尚未填時間也不會跳回整日）', async () => {
    const { user, changes } = renderForm()
    await user.click(allDay())
    expect(allDay().checked).toBe(false)
    expect(startField()).toBeTruthy()
    expect(endField()).toBeTruthy()
    // 只是切換顯示，內容沒有改變
    expect(changes).toHaveLength(0)
  })

  it('改回整日活動時清除開始與結束時間', async () => {
    const { user, last } = renderForm({ payload: { startTime: '09:00', endTime: '12:00' } })
    expect(allDay().checked).toBe(false)
    await user.click(allDay())
    expect(last()).toMatchObject({ startTime: null, endTime: null })
    expect(screen.queryByRole('combobox', { name: /開始時間/ })).toBeNull()
  })

  it('結束時間不晚於開始時間時，在結束時間欄位提示', () => {
    renderForm({ payload: { startTime: '10:00', endTime: '10:00' } })
    expect(endField().getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('結束時間必須晚於開始時間')).toBeTruthy()
    expect(startField().hasAttribute('aria-invalid')).toBe(false)
  })

  it('只填結束時間時，提示一併填寫開始時間', () => {
    renderForm({ payload: { endTime: '12:00' } })
    expect(screen.getByText('填寫結束時間時，請一併填寫開始時間')).toBeTruthy()
  })

  it('直接輸入時間（0930）離開欄位後存成 HH:mm；結束時間選單只列開始之後並標示長度', async () => {
    const { user, last } = renderForm({ payload: { startTime: null, endTime: '12:00' } })
    await user.click(startField())
    await user.keyboard('0930')
    await user.tab()
    expect(last()?.startTime).toBe('09:30')
    expect(screen.queryByText('填寫結束時間時，請一併填寫開始時間')).toBeNull()

    await user.click(endField())
    const list = screen.getByRole('listbox', { name: '選擇結束時間' })
    const options = within(list).getAllByRole('option')
    expect(options[0].textContent).toBe('09:35（5 分鐘）')
    expect(within(list).getByRole('option', { name: /^12:00/ }).textContent).toContain('2 小時 30 分鐘')
  })

  it('伺服器的時間錯誤優先於畫面上的檢查', () => {
    renderForm({ payload: { startTime: '10:00', endTime: '09:00' }, errors: { endTime: '活動時間與其他設定衝突' } })
    expect(screen.getByText('活動時間與其他設定衝突')).toBeTruthy()
    expect(screen.queryByText('結束時間必須晚於開始時間')).toBeNull()
  })
})

describe('EventForm 報名連結', () => {
  it('加入報名連結後可填寫；不接受的連結格式立即提示；可改回不使用', async () => {
    const { user, last } = renderForm()
    await user.click(screen.getByRole('button', { name: '加入報名連結' }))
    expect(last()?.registrationLink).toEqual({ label: '', href: '' })
    const group = screen.getByRole('group', { name: /報名連結/ })
    await user.type(within(group).getByLabelText(/^按鈕文字/), '線上報名')
    await user.type(within(group).getByLabelText(/^連結/), 'javascript:alert(1)')
    expect(within(group).getByText('連結只接受站內路徑（/ 開頭）、電話（tel:+886…）或 https:// 網址')).toBeTruthy()
    await user.clear(within(group).getByLabelText(/^連結/))
    await user.type(within(group).getByLabelText(/^連結/), '/appointment')
    expect(within(group).queryByText(/連結只接受/)).toBeNull()
    expect(last()?.registrationLink).toEqual({ label: '線上報名', href: '/appointment' })

    await user.click(screen.getByRole('button', { name: '不使用報名連結' }))
    expect(last()?.registrationLink).toBeNull()
  })
})
