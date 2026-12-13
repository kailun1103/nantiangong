import { ChevronLeft, ChevronRight } from 'lucide-react'
import { dateParts, formatDate } from '../../../lib/date'
import type { AdminSlot } from '../../../hooks/admin/booking/types'
import { formatMonth, groupSlotsByDate, monthGrid, monthOf, shiftMonth, slotClock } from './slotUtils'

interface Props {
  month: string
  today: string
  slots: AdminSlot[]
  selectedDay: string
  onMonthChange: (month: string) => void
  onSelectDay: (day: string) => void
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

function daySummary(slots: AdminSlot[]): string {
  if (slots.length === 0) return '沒有時段'
  const open = slots.filter((s) => s.isOpen).length
  const booked = slots.reduce((sum, s) => sum + s.activeCount, 0)
  const capacity = slots.reduce((sum, s) => sum + s.capacity, 0)
  return `${slots.length} 個時段${open < slots.length ? `（${slots.length - open} 個關閉）` : ''}，已預約 ${booked}／${capacity}`
}

/**
 * 月曆：每天顯示時段與名額使用（手機只顯示數量），點日期在下方列出當天時段。
 * 以按鈕呈現每一天，鍵盤可逐一操作；目前選取的日期以 aria-pressed 標示。
 */
export default function SlotCalendar({ month, today, slots, selectedDay, onMonthChange, onSelectDay }: Props) {
  const weeks = monthGrid(month)
  const byDate = groupSlotsByDate(slots)

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => onMonthChange(shiftMonth(month, -1))} className="inline-flex size-10 items-center justify-center border border-line-strong hover:border-ink">
            <ChevronLeft size={18} aria-hidden="true" />
            <span className="sr-only">上個月</span>
          </button>
          <h2 className="min-w-[8.5rem] text-center font-sans text-lg font-medium tracking-[0.04em]" aria-live="polite">
            {formatMonth(month)}
          </h2>
          <button type="button" onClick={() => onMonthChange(shiftMonth(month, 1))} className="inline-flex size-10 items-center justify-center border border-line-strong hover:border-ink">
            <ChevronRight size={18} aria-hidden="true" />
            <span className="sr-only">下個月</span>
          </button>
        </div>
        {monthOf(today) !== month && (
          <button type="button" onClick={() => onMonthChange(monthOf(today))} className="btn btn-outline btn-sm">
            回到本月
          </button>
        )}
      </div>

      <div role="group" aria-label={`${formatMonth(month)}月曆`} className="border-t border-l border-line">
        <div aria-hidden="true" className="grid grid-cols-7">
          {WEEKDAYS.map((w) => (
            <div key={w} className="border-r border-b border-line bg-paper-2 py-1.5 text-center text-sm text-ink-soft">
              {w}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} className="grid grid-cols-7">
            {week.map((day) => {
              const daySlots = byDate.get(day) ?? []
              const inMonth = monthOf(day) === month
              const selected = day === selectedDay
              const isToday = day === today
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => onSelectDay(day)}
                  aria-pressed={selected}
                  className={`flex min-h-16 flex-col items-stretch gap-1 border-r border-b border-line p-1 text-left align-top transition-colors md:min-h-28 md:p-1.5 ${
                    selected ? 'bg-[#fbf3f1] outline-2 -outline-offset-2 outline-vermilion' : inMonth ? 'bg-white hover:bg-paper-2/60' : 'bg-paper-2/40 text-ink-muted'
                  }`}
                >
                  {/*
                   * 可讀名稱由這段隱藏文字提供（完整日期＋當天摘要），格內看得到的日期數字包含在其中。
                   * 不用 aria-label：它會取代格內文字，讓可讀名稱不含畫面上的字（WCAG 2.5.3），用語音操作的人可能點不到。
                   * 格內的簡寫（日期數字、時段與名額）只給眼睛看，對輔助科技隱藏，避免重複朗讀。
                   */}
                  <span className="sr-only">{`${formatDate(day)}${isToday ? '（今天）' : ''}，${daySummary(daySlots)}`}</span>
                  <span aria-hidden="true" className={`text-sm tabular-nums ${isToday ? 'inline-flex size-6 items-center justify-center rounded-full bg-vermilion text-white' : ''}`}>
                    {dateParts(day).day}
                  </span>
                  {daySlots.length > 0 && (
                    <>
                      <span aria-hidden="true" className="text-xs text-ink-soft md:hidden">{daySlots.length} 段</span>
                      <span aria-hidden="true" className="hidden flex-col gap-0.5 md:flex">
                        {daySlots.slice(0, 4).map((slot) => {
                          const { start } = slotClock(slot)
                          return (
                            <span
                              key={slot.id}
                              className={`truncate rounded-[2px] px-1 text-xs tabular-nums ${
                                !slot.isOpen ? 'bg-paper-2 text-ink-muted line-through' : slot.activeCount >= slot.capacity ? 'bg-[#fbf0ee] text-vermilion-deep' : 'bg-[#eef4ee] text-[#3d6b47]'
                              }`}
                            >
                              {start} {slot.activeCount}/{slot.capacity}
                            </span>
                          )
                        })}
                        {daySlots.length > 4 && <span className="text-xs text-ink-muted">另 {daySlots.length - 4} 段</span>}
                      </span>
                    </>
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      {/* 手機格子只顯示時段數，說明文字跟著版面切換 */}
      <p className="mt-2 text-sm text-ink-muted md:hidden">格內為當天的時段數，點日期可看各時段的名額與狀態。</p>
      <p className="mt-2 hidden text-sm text-ink-muted md:block">
        格內為「開始時間 已預約／名額」；綠色有空位、紅色額滿、刪除線為關閉。
      </p>
    </div>
  )
}
