// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, within } from '@testing-library/react'
import { ApiError } from '../../lib/api/errors'
import { combineDateTime } from '../../lib/date'
import { renderWithProviders } from '../../test-support/render'
import type { SlotOption, SlotState } from './api'
import StepDateTime from './StepDateTime'

afterEach(cleanup)

/** 台北 date 的 start 起一小時的時段 */
function hourSlot(id: string, date: string, start: string, state: SlotState = 'available', remaining = 2): SlotOption {
  const startsAt = combineDateTime(date, start)
  const endsAt = new Date(startsAt.getTime() + 60 * 60_000)
  const endHour = String(Number(start.slice(0, 2)) + 1).padStart(2, '0')
  return {
    id,
    date,
    start,
    end: `${endHour}:${start.slice(3)}`,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    state,
    remaining: state === 'available' ? remaining : 0,
  }
}

// 12/20（日）有可預約、已預約與暫停受理的時段；12/21 全部被預約；12/22 暫停受理；12/23 可預約
const SLOTS: SlotOption[] = [
  hourSlot('d20-10', '2026-12-20', '10:00', 'available', 2),
  hourSlot('d20-11', '2026-12-20', '11:00', 'full'),
  hourSlot('d20-12', '2026-12-20', '12:00', 'closed'),
  hourSlot('d21-10', '2026-12-21', '10:00', 'full'),
  hourSlot('d22-10', '2026-12-22', '10:00', 'closed'),
  hourSlot('d23-10', '2026-12-23', '10:00', 'available', 1),
]

interface HarnessProps {
  /** null：時段尚未取得（查詢中或失敗） */
  slots?: SlotOption[] | null
  error?: unknown
  refreshing?: boolean
  specialDateOnly?: boolean
  allowMultiSlot?: boolean
  initial?: { date?: string; slotId?: string; slotCount?: number }
  errors?: { date?: string; time?: string }
  onRetry?: () => void
  onChooseService?: () => void
  onDate?: (iso: string) => void
  onSlot?: (id: string) => void
  onSlotCount?: (count: number) => void
}

/** 依頁面的做法保存所選日期、時段與長度（改日期或時段時長度回到 1） */
function Harness({
  slots = SLOTS,
  error = null,
  refreshing = false,
  specialDateOnly = false,
  allowMultiSlot = false,
  initial = {},
  errors = {},
  onRetry = () => {},
  onChooseService = () => {},
  onDate = () => {},
  onSlot = () => {},
  onSlotCount = () => {},
}: HarnessProps) {
  const [date, setDate] = useState(initial.date ?? '')
  const [slotId, setSlotId] = useState(initial.slotId ?? '')
  const [slotCount, setSlotCount] = useState(initial.slotCount ?? 1)
  return (
    <StepDateTime
      slots={slots ?? undefined}
      refreshing={refreshing}
      error={error}
      onRetry={onRetry}
      onChooseService={onChooseService}
      specialDateOnly={specialDateOnly}
      allowMultiSlot={allowMultiSlot}
      date={date}
      slotId={slotId}
      slotCount={slotCount}
      errors={errors}
      onDate={(iso) => {
        onDate(iso)
        setDate(iso)
        setSlotId('')
        setSlotCount(1)
      }}
      onSlot={(id) => {
        onSlot(id)
        setSlotId(id)
        setSlotCount(1)
      }}
      onSlotCount={(count) => {
        onSlotCount(count)
        setSlotCount(count)
      }}
    />
  )
}

function renderStep(props: HarnessProps = {}) {
  return renderWithProviders(<Harness {...props} />, { admin: null })
}

const dateGroup = () => screen.getByRole('group', { name: '預約日期' })
const timeGroup = () => screen.getByRole('group', { name: '預約時段' })

describe('StepDateTime 查詢狀態', () => {
  it('時段查詢中顯示載入提示（role=status）', () => {
    renderStep({ slots: null })
    expect(screen.getByRole('status').textContent).toContain('正在查詢可預約時段…')
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('查詢失敗時顯示原因與「重新查詢」，並提供人工聯絡入口', async () => {
    const onRetry = vi.fn()
    const { user } = renderStep({
      slots: null,
      error: new ApiError({ status: 503, code: 'HTTP_503', message: '系統暫時無法處理，請稍後再試。' }),
      onRetry,
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('暫時無法取得可預約時段。系統暫時無法處理，請稍後再試。')
    await user.click(within(alert).getByRole('button', { name: '重新查詢' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('link', { name: /LINE 諮詢/ })).toBeTruthy()
  })

  it('服務已暫停預約時改為提示改選服務，不提供重新查詢', async () => {
    const onChooseService = vi.fn()
    const { user } = renderStep({
      slots: null,
      error: new ApiError({ status: 409, code: 'SERVICE_UNAVAILABLE', message: '服務暫停' }),
      onChooseService,
    })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('這項服務目前暫停線上預約')
    expect(within(alert).queryByRole('button', { name: '重新查詢' })).toBeNull()
    await user.click(within(alert).getByRole('button', { name: '改選服務' }))
    expect(onChooseService).toHaveBeenCalledTimes(1)
  })

  it('沒有任何時段時不製造日期，改提示聯絡本宮；特定日期服務說明日期尚未公布', () => {
    renderStep({ slots: [], specialDateOnly: true })
    expect(screen.getByText('目前沒有開放線上預約的時段')).toBeTruthy()
    expect(screen.getByText(/這項服務的辦理日期尚未公布。/)).toBeTruthy()
    expect(screen.getByText('此服務僅於宮方排定的特定日期辦理，下方列出已開放的日期。')).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('背景更新名額時保留畫面，只顯示更新提示', () => {
    renderStep({ refreshing: true })
    expect(screen.getByText('正在更新剩餘名額…')).toBeTruthy()
    expect(within(dateGroup()).getAllByRole('radio')).toHaveLength(4)
  })
})

describe('StepDateTime 選擇日期與時段', () => {
  it('日期依狀態標示：可預約的可選，整天已預約為「已約滿」、關閉為「暫停受理」且不能選', () => {
    renderStep()
    const dates = within(dateGroup()).getAllByRole('radio') as HTMLInputElement[]
    expect(dates.map((d) => d.value)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'])
    expect(screen.getByRole('radio', { name: '2026年12月20日（日），可預約' }).hasAttribute('disabled')).toBe(false)
    expect(screen.getByRole('radio', { name: '2026年12月21日（一），已約滿' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('radio', { name: '2026年12月22日（二），暫停受理' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('radio', { name: '2026年12月23日（三），可預約' }).hasAttribute('disabled')).toBe(false)
    // 還沒選日期：時段區提示先選日期
    expect(within(timeGroup()).getByText('請先選擇日期，再選擇時段。')).toBeTruthy()
    expect(screen.queryByText('近期時段都已約滿或暫停受理')).toBeNull()
  })

  it('選日期後列出當天時段：可預約顯示剩餘名額，已被預約與暫停受理的仍列出但不能選', async () => {
    const onDate = vi.fn()
    const onSlot = vi.fn()
    const { user } = renderStep({ onDate, onSlot })
    await user.click(screen.getByRole('radio', { name: /2026年12月20日/ }))
    expect(onDate).toHaveBeenCalledWith('2026-12-20')

    const times = within(timeGroup()).getAllByRole('radio')
    expect(times).toHaveLength(3)
    const open = within(timeGroup()).getByRole('radio', { name: '10:00 到 11:00，剩 2 位' })
    expect(open.hasAttribute('disabled')).toBe(false)
    expect(within(timeGroup()).getByRole('radio', { name: '11:00 到 12:00，已預約' }).hasAttribute('disabled')).toBe(true)
    expect(within(timeGroup()).getByRole('radio', { name: '12:00 到 13:00，暫停受理' }).hasAttribute('disabled')).toBe(true)

    await user.click(open)
    expect(onSlot).toHaveBeenCalledWith('d20-10')
    expect((open as HTMLInputElement).checked).toBe(true)
    // 一般服務不出現「要預約多久？」
    expect(screen.queryByRole('group', { name: '要預約多久？' })).toBeNull()
  })

  it('鍵盤：方向鍵在日期間移動會略過不能選的日期', async () => {
    const onDate = vi.fn()
    const { user } = renderStep({ onDate })
    await user.click(screen.getByRole('radio', { name: /2026年12月20日/ }))
    await user.keyboard('{ArrowRight}')
    const dec23 = screen.getByRole('radio', { name: /2026年12月23日/ }) as HTMLInputElement
    expect(dec23.checked).toBe(true)
    expect(document.activeElement).toBe(dec23)
    expect(onDate.mock.calls).toEqual([['2026-12-20'], ['2026-12-23']])
  })

  it('所有日期都不能預約時，提示改以 LINE 或電話聯繫', () => {
    renderStep({ slots: SLOTS.filter((s) => s.state !== 'available') })
    expect(screen.getByText('近期時段都已約滿或暫停受理')).toBeTruthy()
    expect(within(dateGroup()).getAllByRole('radio').every((radio) => radio.hasAttribute('disabled'))).toBe(true)
  })

  it('所選日期已沒有時段時，提示改選其他日期', () => {
    renderStep({ initial: { date: '2026-12-25' } })
    expect(within(timeGroup()).getByText('這一天已沒有可預約的時段，請改選其他日期。')).toBeTruthy()
  })

  it('日期與時段的錯誤訊息以 aria-describedby 關聯到各自的群組', () => {
    renderStep({ errors: { date: '請選擇預約日期', time: '選好日期後，請再選擇時段' } })
    expect(dateGroup().getAttribute('aria-describedby')).toBe('err-date')
    expect(timeGroup().getAttribute('aria-describedby')).toBe('err-time')
    expect(document.getElementById('err-date')?.textContent).toBe('請選擇預約日期')
    expect(document.getElementById('err-time')?.textContent).toBe('選好日期後，請再選擇時段')
  })
})

describe('StepDateTime 連續預約多個時段', () => {
  // 12/20 10:00–13:00 三個相接的可預約時段，13:00 已有人預約
  const RUN = [
    hourSlot('r10', '2026-12-20', '10:00'),
    hourSlot('r11', '2026-12-20', '11:00'),
    hourSlot('r12', '2026-12-20', '12:00'),
    hourSlot('r13', '2026-12-20', '13:00', 'full'),
  ]

  it('選好開始時段後列出可預約的長度，並說明最多能連續預約多久與原因', async () => {
    const { user } = renderStep({ slots: RUN, allowMultiSlot: true, initial: { date: '2026-12-20' } })
    expect(screen.getByText('這項服務可以連續預約多個時段：先選開始的時段，再選要預約多久。')).toBeTruthy()
    expect(screen.queryByRole('group', { name: '要預約多久？' })).toBeNull()

    await user.click(within(timeGroup()).getByRole('radio', { name: /^10:00 到 11:00/ }))
    const duration = screen.getByRole('group', { name: '要預約多久？' })
    expect(within(duration).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual([
      '1 小時',
      '2 小時（到 12:00）',
      '3 小時（到 13:00）',
    ])
    expect(duration.getAttribute('aria-describedby')).toBe('slot-count-hint')
    expect(document.getElementById('slot-count-hint')?.textContent).toBe('從 10:00 開始，最多可以連續預約 3 小時（13:00 的時段已有人預約）')
    expect(screen.getByText(/您選的時間：/).textContent).toBe('您選的時間：12月20日（週日）10:00–11:00，共 1 小時')
  })

  it('選擇長度後，包含在內的時段標示「已包含」，摘要顯示整段時間', async () => {
    const onSlotCount = vi.fn()
    const { user } = renderStep({ slots: RUN, allowMultiSlot: true, initial: { date: '2026-12-20', slotId: 'r10' }, onSlotCount })
    await user.click(screen.getByRole('radio', { name: '3 小時（到 13:00）' }))
    expect(onSlotCount).toHaveBeenCalledWith(3)
    expect(within(timeGroup()).getByRole('radio', { name: '11:00 到 12:00，剩 2 位，已包含在您選的時間內' })).toBeTruthy()
    expect(within(timeGroup()).getByRole('radio', { name: '12:00 到 13:00，剩 2 位，已包含在您選的時間內' })).toBeTruthy()
    // 起始時段本身不標示「已包含」
    expect(within(timeGroup()).getByRole('radio', { name: '10:00 到 11:00，剩 2 位' })).toBeTruthy()
    expect(screen.getByText(/您選的時間：/).textContent).toBe('您選的時間：12月20日（週日）10:00–13:00，共 3 小時')
  })

  it('改選開始時段時長度回到 1，「已包含」標示隨之清除', async () => {
    const { user } = renderStep({ slots: RUN, allowMultiSlot: true, initial: { date: '2026-12-20', slotId: 'r10', slotCount: 3 } })
    expect(within(timeGroup()).getAllByText('已包含')).toHaveLength(2)
    await user.click(within(timeGroup()).getByRole('radio', { name: /^11:00 到 12:00/ }))
    expect(within(timeGroup()).queryAllByText('已包含')).toHaveLength(0)
    expect((screen.getByRole('radio', { name: '1 小時' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getAllByRole('radio', { name: /小時/ }).map((r) => r.closest('label')?.textContent)).toEqual(['1 小時', '2 小時（到 13:00）'])
  })

  it('所選長度已超出仍可預約的範圍（名額剛變動）時不標示整段，也不顯示摘要', () => {
    renderStep({ slots: RUN, allowMultiSlot: true, initial: { date: '2026-12-20', slotId: 'r10', slotCount: 4 } })
    expect(within(timeGroup()).queryAllByText('已包含')).toHaveLength(0)
    expect(screen.queryByText(/您選的時間：/)).toBeNull()
    expect(within(screen.getByRole('group', { name: '要預約多久？' })).getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false)
  })
})
