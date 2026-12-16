import type { MouseEvent } from 'react'
import { dateParts } from '../../../../lib/date'
import type { InternalSchedule } from '../../../../hooks/admin/booking/types'
import { formatMonth, groupSlotsByDate, monthGrid, monthOf } from '../slotUtils'
import { daySummary, formatMonthDay, remainLabel, TONE_TEXT, type DaySummary } from './daySummary'
import type { CopyTargetPreview, MonthViewProps } from './types'
import { useLongPress } from './useLongPress'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

/*
 * 手機（寬度 < 700px，max-[700px]:）：格子變矮、內部行程改成細色條、摘要用短字（剩3／滿／關閉）、不顯示「＋」。
 * Tailwind 只認得原始碼裡完整寫出的 class，所以每個斷點 class 都直接寫出來，不用變數組合。
 */

type CopyTagTone = 'source' | 'ok' | 'part' | 'bad'

const COPY_TAG_CLASS: Record<CopyTagTone, string> = {
  source: 'bg-ink text-white',
  ok: 'border border-line-strong bg-white text-ink',
  part: 'bg-[#fbf3e0] text-[#8a6116]',
  bad: 'bg-[#fbf0ee] text-vermilion-deep',
}

/** 複製目標格的標記：全部可貼「3 段」、部分重疊「2 段，有重疊」、全部重疊「重疊」；還沒有預覽結果時「已選」 */
function copyTag(target: CopyTargetPreview | undefined): { text: string; tone: CopyTagTone } {
  if (!target || target.total === 0) return { text: '已選', tone: 'ok' }
  if (target.ok === target.total) return { text: `${target.total} 段`, tone: 'ok' }
  if (target.ok > 0) return { text: `${target.ok} 段，有重疊`, tone: 'part' }
  return { text: '重疊', tone: 'bad' }
}

function summaryLabel(summary: DaySummary | null): string {
  if (!summary) return '沒有時段'
  const closed = summary.closed > 0 && summary.closed < summary.count ? `（${summary.closed} 個關閉）` : ''
  const remain = summary.tone === 'closed' ? '全部關閉' : remainLabel(summary.tone, summary.remaining)
  return `${summary.count} 個時段${closed}，${remain}`
}

/** 整天的行程排前面，其餘依開始時間 */
function groupSchedulesByDate(schedules: readonly InternalSchedule[]): Map<string, InternalSchedule[]> {
  const sorted = [...schedules].sort(
    (a, b) =>
      Number(b.allDay) - Number(a.allDay) ||
      (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
      a.title.localeCompare(b.title),
  )
  const groups = new Map<string, InternalSchedule[]>()
  for (const schedule of sorted) groups.set(schedule.date, [...(groups.get(schedule.date) ?? []), schedule])
  return groups
}

function scheduleText(schedule: InternalSchedule): string {
  return schedule.allDay || !schedule.startTime ? schedule.title : `${schedule.startTime} ${schedule.title}`
}

function scheduleTitle(schedule: InternalSchedule): string {
  const when = schedule.allDay ? '整天' : `${schedule.startTime ?? ''}–${schedule.endTime ?? ''}`
  return `內部行程：${schedule.title}（${when}）`
}

/** 格子裡的按鈕自己處理點擊，不再讓外層格子當成「點這天」 */
function only(handler: () => void) {
  return (event: MouseEvent) => {
    event.stopPropagation()
    handler()
  }
}

/** 點兩下／長按是否落在格子的空白處（不是日期、「＋」或行程按鈕） */
const onButton = (event: { target: EventTarget }) => event.target instanceof Element && event.target.closest('button') !== null

/**
 * 月檢視：每格只放這天的總覽（內部行程、時段數、剩餘名額），細節在右側面板。
 * 整格都可以用滑鼠點；鍵盤與讀屏軟體使用格內的日期按鈕（名稱是完整日期加當天摘要）、「＋」與行程按鈕。
 * 複製模式下點格內任何地方都是選取／取消這天，由工作區決定能不能選。
 * 點兩下格子的空白處（觸控：長按）開啟快速新增選單；過去的日期與複製模式下沒有。
 */
export function MonthView({
  month,
  today,
  slots,
  schedules,
  selectedDate,
  selectedScheduleId,
  preview,
  copy,
  onPickDay,
  onOpenSchedule,
  onAddSlot,
  onQuickAdd,
}: MonthViewProps) {
  const weeks = monthGrid(month)
  const slotsByDate = groupSlotsByDate(slots)
  const schedulesByDate = groupSchedulesByDate(schedules)
  const copyPreview = preview?.kind === 'copy' ? new Map(preview.targets.map((target) => [target.date, target])) : null
  const copying = copy !== null
  const longPress = useLongPress()

  /** 點兩下（觸控：長按）格子空白處：快速新增選單。過去的日期與複製模式不處理 */
  const quickAddOn = (day: string) => (onQuickAdd && !copying && day >= today ? onQuickAdd : null)

  return (
    <div>
      <div role="group" aria-label={`${formatMonth(month)}月曆`} className="border-t border-l border-line bg-white">
        <div aria-hidden="true" className="grid grid-cols-7">
          {WEEKDAYS.map((w) => (
            <div key={w} className="border-r border-b border-line bg-paper-2 py-1 text-center text-sm text-ink-soft">
              {w}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} className="grid grid-cols-7">
            {week.map((day) => {
              const daySlots = slotsByDate.get(day) ?? []
              const daySchedules = schedulesByDate.get(day) ?? []
              const summary = daySummary(daySlots)
              const inMonth = monthOf(day) === month
              const past = day < today
              const isToday = day === today
              const selected = !copying && day === selectedDate
              const isSource = copying && day === copy.sourceDate
              const isTarget = copying && !isSource && copy.targets.includes(day)
              const tag = isSource ? { text: '來源', tone: 'source' as const } : isTarget ? copyTag(copyPreview?.get(day)) : null
              const editing = preview?.kind === 'slot' && Boolean(preview.slotId) && preview.date === day
              const ghost =
                preview?.kind === 'slot' && !preview.slotId && preview.date === day
                  ? `${preview.startTime} 新時段`
                  : preview?.kind === 'batch' && preview.date === day && preview.items.some((item) => item.ok)
                    ? `新增 ${preview.items.filter((item) => item.ok).length} 段`
                    : null

              const label = [
                `${formatMonthDay(day)}${isToday ? '（今天）' : ''}`,
                summaryLabel(summary),
                ...(daySchedules.length ? [`${daySchedules.length} 個內部行程`] : []),
                ...(isSource ? ['複製來源'] : []),
                ...(isTarget && tag ? [tag.text === '已選' ? '已選' : `已選，${tag.text}`] : []),
              ].join('，')

              let state: string
              if (isSource) state = 'bg-white outline-2 outline-dashed -outline-offset-3 outline-ink'
              else if (isTarget) state = 'bg-[#fff6f4] outline-2 -outline-offset-2 outline-vermilion'
              else if (editing) state = `${selected ? 'bg-[#fbf3f1]' : inMonth ? 'bg-white' : 'bg-[#f7f3ed]'} outline-2 outline-dashed -outline-offset-3 outline-vermilion`
              else if (selected) state = 'bg-[#fbf3f1] outline-2 -outline-offset-2 outline-vermilion'
              else state = inMonth ? 'bg-white hover:bg-[#fdfbf8]' : 'bg-[#f7f3ed] hover:bg-[#f4efe7]'
              const cursor = !copying ? 'cursor-pointer' : !isSource && !isTarget && past ? 'cursor-not-allowed' : 'cursor-copy'
              const quickAdd = quickAddOn(day)

              // select-none 與 -webkit-touch-callout：點兩下、長按時不選取文字，也不跳出系統的長按選單
              return (
                <div
                  key={day}
                  data-date={day}
                  onClick={() => onPickDay(day)}
                  onDoubleClick={(event) => {
                    if (quickAdd && !onButton(event)) quickAdd({ date: day, x: event.clientX, y: event.clientY })
                  }}
                  {...longPress((event) => (quickAdd && !onButton(event) ? (point) => quickAdd({ date: day, ...point }) : null))}
                  className={`group relative flex min-h-[108px] min-w-0 flex-col gap-[3px] border-r border-b border-line px-1.5 pt-1 pb-[7px] select-none [-webkit-touch-callout:none] max-[700px]:min-h-[68px] max-[700px]:p-[3px] ${state} ${cursor} ${inMonth ? '' : 'text-ink-muted'}`}
                >
                  <div className="flex min-h-[26px] items-center justify-between gap-1">
                    {/*
                     * 可讀名稱由隱藏文字提供（完整日期＋當天摘要），畫面上的日期數字包含在其中。
                     * 不用 aria-label：它會取代按鈕內的文字，讓名稱不含畫面上的字（WCAG 2.5.3）。
                     */}
                    <button
                      type="button"
                      onClick={only(() => onPickDay(day))}
                      aria-pressed={copying ? isTarget : selected}
                      className={`inline-flex h-[26px] min-w-[26px] cursor-[inherit] items-center justify-center rounded-full px-1 text-sm tabular-nums ${isToday ? 'bg-vermilion text-white' : ''}`}
                    >
                      <span className="sr-only">{label}</span>
                      <span aria-hidden="true">{dateParts(day).day}</span>
                    </button>
                    {!past && !copying && (
                      <button
                        type="button"
                        onClick={only(() => onAddSlot(day))}
                        title="新增時段"
                        className="inline-flex size-[26px] cursor-pointer items-center justify-center rounded-[2px] border border-line-strong bg-white text-base leading-none text-ink-soft opacity-0 group-hover:opacity-100 hover:border-vermilion hover:text-vermilion focus-visible:opacity-100 [@media(hover:none)]:opacity-100 max-[700px]:hidden"
                      >
                        <span aria-hidden="true">＋</span>
                        <span className="sr-only">在 {formatMonthDay(day)} 新增時段</span>
                      </button>
                    )}
                  </div>

                  {daySchedules.length > 0 && (
                    <>
                      <div className="flex flex-col gap-[3px] max-[700px]:hidden">
                        {daySchedules.map((schedule) => {
                          const chipClass = `block w-full min-w-0 truncate rounded-[2px] bg-[#e9eef4] px-[5px] text-left text-[12.5px] leading-[21px] text-[#3f5266] tabular-nums ${
                            schedule.id === selectedScheduleId ? 'outline-1 -outline-offset-1 outline-[#3f5266]' : ''
                          }`
                          const content = (
                            <>
                              <span className="sr-only">內部行程：</span>
                              {scheduleText(schedule)}
                            </>
                          )
                          // 複製模式下行程只是說明，點它跟點格子一樣是選取這天
                          return copying ? (
                            <span key={schedule.id} title={scheduleTitle(schedule)} className={chipClass}>
                              {content}
                            </span>
                          ) : (
                            <button
                              key={schedule.id}
                              type="button"
                              onClick={only(() => onOpenSchedule(schedule.id, day))}
                              title={scheduleTitle(schedule)}
                              className={`${chipClass} cursor-pointer hover:brightness-[.96]`}
                            >
                              {content}
                            </button>
                          )
                        })}
                      </div>
                      <span aria-hidden="true" className="hidden h-1 w-full rounded-[2px] bg-[#6d86a3] max-[700px]:block" />
                    </>
                  )}

                  {ghost && (
                    <span
                      aria-hidden="true"
                      className="block truncate rounded-[2px] border border-dashed border-vermilion bg-white px-[5px] text-[12.5px] leading-[19px] text-vermilion-deep tabular-nums max-[700px]:hidden"
                    >
                      {ghost}
                    </span>
                  )}

                  {summary && (
                    <div aria-hidden="true" className="mt-auto flex flex-col gap-px text-[13px] leading-[1.4] max-[700px]:text-xs">
                      <span className="text-ink-muted max-[700px]:hidden">
                        {summary.count} 段{summary.closed > 0 && summary.closed < summary.count ? `（${summary.closed} 段關閉）` : ''}
                      </span>
                      <span className={TONE_TEXT[summary.tone]}>
                        <span className="max-[700px]:hidden">{remainLabel(summary.tone, summary.remaining)}</span>
                        <span className="hidden max-[700px]:inline">{remainLabel(summary.tone, summary.remaining, 'short')}</span>
                      </span>
                    </div>
                  )}

                  {tag && (
                    <span
                      aria-hidden="true"
                      className={`self-start rounded-[2px] px-1.5 text-xs leading-5 font-medium ${summary ? 'mt-[3px]' : 'mt-auto'} max-[700px]:px-[3px] max-[700px]:text-[11px] ${COPY_TAG_CLASS[tag.tone]}`}
                    >
                      {tag.text}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <p className="mt-2.5 flex items-center gap-1.5 text-sm text-ink-muted">
        <span aria-hidden="true" className="inline-block size-3.5 rounded-[2px] border border-[#c3cfdc] bg-[#e9eef4]" />
        內部行程
      </p>
    </div>
  )
}
