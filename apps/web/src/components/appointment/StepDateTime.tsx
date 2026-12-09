import { useMemo } from 'react'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import { getErrorMessage } from '../../lib/api/errors'
import { dateParts, formatDate } from '../../lib/date'
import Notice from '../ui/Notice'
import { isServiceUnavailable, type SlotOption, type SlotState } from './api'
import ContactFallback from './ContactFallback'
import FieldError from './FieldError'

interface Props {
  slots: SlotOption[] | undefined
  /** 背景重新查詢中（保留畫面，僅提示） */
  refreshing: boolean
  error: unknown
  onRetry: () => void
  /** 服務已暫停預約時，回到第一步改選服務 */
  onChooseService: () => void
  specialDateOnly: boolean
  date: string
  slotId: string
  errors: { date?: string; time?: string }
  onDate: (iso: string) => void
  onSlot: (slotId: string) => void
}

interface DateGroup {
  iso: string
  slots: SlotOption[]
  /** 當天整體狀態：有任何可預約時段即 available */
  state: SlotState
}

const STATE_LABEL: Record<SlotState, string> = {
  available: '可預約',
  full: '額滿',
  closed: '暫停受理',
}

function groupByDate(slots: SlotOption[]): DateGroup[] {
  const groups = new Map<string, SlotOption[]>()
  for (const slot of slots) {
    const list = groups.get(slot.date) ?? []
    list.push(slot)
    groups.set(slot.date, list)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([iso, list]) => ({
      iso,
      slots: list,
      state: list.some((s) => s.state === 'available') ? 'available' : list.some((s) => s.state === 'full') ? 'full' : 'closed',
    }))
}

function slotStatusText(slot: SlotOption): string {
  if (slot.state === 'available') return `剩 ${slot.remaining} 位`
  return STATE_LABEL[slot.state]
}

const chip =
  'flex flex-col items-center justify-center rounded-[2px] border border-line-strong bg-white transition-colors peer-checked:border-vermilion peer-checked:bg-vermilion peer-checked:text-paper peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-vermilion peer-disabled:border-line peer-disabled:bg-paper-2 peer-disabled:text-ink-muted'

export default function StepDateTime({
  slots,
  refreshing,
  error,
  onRetry,
  onChooseService,
  specialDateOnly,
  date,
  slotId,
  errors,
  onDate,
  onSlot,
}: Props) {
  const groups = useMemo(() => (slots ? groupByDate(slots) : []), [slots])
  const selectedGroup = groups.find((g) => g.iso === date)

  const heading = (
    <div>
      <h2 className="font-serif text-[1.625rem] tracking-[0.1em]">選擇日期與時段</h2>
      <p className="mt-2 text-ink-soft">日期與時段由宮方安排，每個時段顯示目前剩餘名額。送出後仍須宮方確認。</p>
      {specialDateOnly && <Notice className="mt-5">此服務僅於宮方排定的特定日期辦理，下方列出已開放的日期。</Notice>}
    </div>
  )

  if (!slots) {
    if (isServiceUnavailable(error)) {
      return (
        <div className="space-y-8">
          {heading}
          <div role="alert" className="space-y-4">
            <p className="text-vermilion">這項服務目前暫停線上預約，請改選其他服務，或透過 LINE、電話詢問。</p>
            <button type="button" onClick={onChooseService} className="btn btn-outline">
              改選服務
            </button>
          </div>
          <ContactFallback title="也可以直接聯繫本宮" />
        </div>
      )
    }
    if (error) {
      return (
        <div className="space-y-8">
          {heading}
          <div role="alert" className="space-y-4">
            <p className="text-vermilion">暫時無法取得可預約時段。{getErrorMessage(error)}</p>
            <button type="button" onClick={onRetry} className="btn btn-outline">
              <RefreshCw size={18} aria-hidden="true" />
              重新查詢
            </button>
          </div>
          <ContactFallback title="也可以直接聯繫本宮">
            <p>透過 LINE 或電話詢問服務日期與時段。</p>
          </ContactFallback>
        </div>
      )
    }
    return (
      <div className="space-y-8">
        {heading}
        <p role="status" className="flex items-center gap-3 text-ink-muted">
          <LoaderCircle size={20} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          正在查詢可預約時段…
        </p>
      </div>
    )
  }

  if (groups.length === 0) {
    return (
      <div className="space-y-8">
        {heading}
        <ContactFallback title="目前沒有開放線上預約的時段">
          <p>
            {specialDateOnly ? '這項服務的辦理日期尚未公布。' : '近期時段尚未開放或已全部安排。'}
            請透過 LINE 或電話與本宮聯繫，詢問可辦理的日期。
          </p>
        </ContactFallback>
        <FieldError id="err-time" message={errors.time} />
      </div>
    )
  }

  const noneAvailable = groups.every((g) => g.state !== 'available')

  return (
    <div className="space-y-10">
      {heading}

      <p aria-live="polite" className="min-h-0 text-[0.9375rem] text-ink-muted">
        {refreshing ? '正在更新剩餘名額…' : ''}
      </p>

      {noneAvailable && (
        <ContactFallback title="近期時段都已額滿或暫停受理">
          <p>請透過 LINE 或電話與本宮聯繫，詢問其他可辦理的日期。</p>
        </ContactFallback>
      )}

      <fieldset id="field-date" className="min-w-0" aria-describedby={errors.date ? 'err-date' : undefined}>
        <legend className="text-lg font-medium">預約日期</legend>
        <div className="no-scrollbar -mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-2 md:mx-0 md:grid md:grid-cols-7 md:overflow-visible md:px-0">
          {groups.map((g) => {
            const { month, day, weekday } = dateParts(g.iso)
            const enabled = g.state === 'available'
            return (
              <label key={g.iso} className={`relative shrink-0 ${enabled ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                <input
                  type="radio"
                  name="date"
                  value={g.iso}
                  disabled={!enabled}
                  checked={date === g.iso}
                  onChange={() => onDate(g.iso)}
                  className="peer sr-only"
                />
                <span className={`${chip} h-[6rem] w-[4.5rem] md:w-auto`} aria-hidden="true">
                  <span className="text-sm">{month}月</span>
                  <span className="font-serif text-2xl leading-tight tabular-nums">{day}</span>
                  <span className="text-sm">週{weekday}</span>
                  <span className="mt-0.5 text-xs">{STATE_LABEL[g.state]}</span>
                </span>
                <span className="sr-only">
                  {formatDate(g.iso)}，{STATE_LABEL[g.state]}
                </span>
              </label>
            )
          })}
        </div>
        <FieldError id="err-date" message={errors.date} />
      </fieldset>

      <fieldset id="field-time" className="min-w-0" aria-describedby={errors.time ? 'err-time' : undefined}>
        <legend className="text-lg font-medium">預約時段</legend>
        {selectedGroup ? (
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {selectedGroup.slots.map((s) => {
              const enabled = s.state === 'available'
              return (
                <label key={s.id} className={`relative ${enabled ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                  <input
                    type="radio"
                    name="slot"
                    value={s.id}
                    disabled={!enabled}
                    checked={slotId === s.id}
                    onChange={() => onSlot(s.id)}
                    className="peer sr-only"
                  />
                  <span className={`${chip} min-h-16 px-2 py-2`} aria-hidden="true">
                    <span className="font-medium tabular-nums">
                      {s.start}–{s.end}
                    </span>
                    <span className="text-sm">{slotStatusText(s)}</span>
                  </span>
                  <span className="sr-only">
                    {s.start} 到 {s.end}，{slotStatusText(s)}
                  </span>
                </label>
              )
            })}
          </div>
        ) : (
          <p tabIndex={-1} className="mt-3 text-ink-muted outline-none">
            {date ? '這一天已沒有可預約的時段，請改選其他日期。' : '請先選擇日期，再選擇時段。'}
          </p>
        )}
        <FieldError id="err-time" message={errors.time} />
      </fieldset>
    </div>
  )
}
