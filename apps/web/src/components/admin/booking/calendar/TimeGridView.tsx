import { useMemo, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import type { AdminSlot, InternalSchedule } from '../../../../hooks/admin/booking/types'
import { dateParts, formatDate } from '../../../../lib/date'
import { fromMin, toMin } from './time'
import type { CalendarPreview, CopyModeInfo, TimeGridViewProps } from './types'
import { useLongPress, type LongPressPoint } from './useLongPress'

/*
 * 週／日檢視的時間軸：左側時刻、上方日期列與「行程」列，下方每天一欄，時段依起訖時間排在欄內。
 * 點空白時間回報 30 分鐘為單位的開始時間；內部行程的底色範圍可以點開行程；複製模式下點欄一律選日期。
 * 滑鼠移到空白時間時畫出「＋ HH:MM」；鍵盤使用者改用日期按鈕、時段按鈕、行程按鈕與面板。
 * 點兩下空白時間（觸控：長按）開啟快速新增選單，帶 30 分鐘為單位的開始時間。
 */

const DAY_START = 7 * 60
const DAY_END = 21 * 60
const DAY_MINUTES = 24 * 60
/** 點空白時間的單位（分鐘） */
const CELL = 30

interface Span {
  start: number
  end: number
}

type GhostTone = 'new' | 'ok' | 'bad'

interface Ghost {
  key: string
  startTime: string
  endTime: string
  label: string
  tone: GhostTone
}

interface SchedulePreviewBand {
  allDay: boolean
  span: Span
  label: string
}

interface DayModel {
  date: string
  past: boolean
  slots: AdminSlot[]
  schedules: InternalSchedule[]
  /** 畫成底色的行程（正在修改時間的那筆改畫預覽） */
  bands: InternalSchedule[]
  ghosts: Ghost[]
  schedulePreview: SchedulePreviewBand | null
}

interface CopyTag {
  text: string
  tone: 'src' | 'ok' | 'part' | 'bad'
}

/** HH:mm 起訖換成分鐘；結束不晚於開始（例如到午夜的 00:00）視為到當天結束 */
function spanOf(startTime: string, endTime: string): Span {
  const start = toMin(startTime)
  const end = toMin(endTime)
  return { start, end: end > start ? end : DAY_MINUTES }
}

function scheduleSpan(schedule: InternalSchedule): Span {
  if (schedule.allDay || !schedule.startTime || !schedule.endTime) return { start: 0, end: DAY_MINUTES }
  return spanOf(schedule.startTime, schedule.endTime)
}

const validClock = (startTime?: string, endTime?: string): boolean => Boolean(startTime && endTime && endTime > startTime)

const byStart = (a: AdminSlot, b: AdminSlot) => a.startTime.localeCompare(b.startTime)

/** 整天行程在前，其餘依開始時間 */
function bySchedule(a: InternalSchedule, b: InternalSchedule): number {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1
  return (a.startTime ?? '').localeCompare(b.startTime ?? '')
}

function slotTone(slot: AdminSlot): 'open' | 'full' | 'closed' {
  if (!slot.isOpen) return 'closed'
  return slot.remaining <= 0 ? 'full' : 'open'
}

/** 剩餘名額文字：剩 2 位／剩 2／已滿／關閉 */
function remainLabel(slot: AdminSlot, long: boolean): string {
  const tone = slotTone(slot)
  if (tone === 'closed') return '關閉'
  if (tone === 'full') return '已滿'
  return long ? `剩 ${slot.remaining} 位` : `剩 ${slot.remaining}`
}

/** 服務簡稱：取名稱前兩個字（補運祭改 → 補運） */
const serviceShort = (name: string) => Array.from(name).slice(0, 2).join('')

/** 時段預覽（新增或修改時間）；修改但時間沒變時不畫預覽，維持原本的時段 */
function slotPreviewOf(preview: CalendarPreview | null, slots: AdminSlot[]) {
  if (preview?.kind !== 'slot' || !validClock(preview.startTime, preview.endTime)) return null
  const original = preview.slotId ? slots.find((s) => s.id === preview.slotId) : undefined
  if (original && original.date === preview.date && original.startTime === preview.startTime && original.endTime === preview.endTime) {
    return null
  }
  return preview
}

function schedulePreviewOf(preview: CalendarPreview | null, schedules: InternalSchedule[]) {
  if (preview?.kind !== 'schedule') return null
  if (!preview.allDay && !validClock(preview.startTime, preview.endTime)) return null
  const original = preview.scheduleId ? schedules.find((s) => s.id === preview.scheduleId) : undefined
  if (
    original &&
    original.date === preview.date &&
    original.allDay === preview.allDay &&
    (preview.allDay || (original.startTime === preview.startTime && original.endTime === preview.endTime))
  ) {
    return null
  }
  return preview
}

function ghostsOn(date: string, preview: CalendarPreview | null, slotPreview: ReturnType<typeof slotPreviewOf>): Ghost[] {
  if (slotPreview && slotPreview.date === date) {
    return [{ key: 'slot', startTime: slotPreview.startTime, endTime: slotPreview.endTime, label: slotPreview.slotId ? '新時間' : '新時段', tone: 'new' }]
  }
  if (preview?.kind === 'batch' && preview.date === date) {
    return preview.items
      .filter((item) => validClock(item.startTime, item.endTime))
      .map((item, i) => ({ key: `batch-${i}`, startTime: item.startTime, endTime: item.endTime, label: item.ok ? '' : '重疊', tone: item.ok ? 'new' : 'bad' }))
  }
  if (preview?.kind === 'copy') {
    const target = preview.targets.find((t) => t.date === date)
    if (!target) return []
    return target.items
      .filter((item) => validClock(item.startTime, item.endTime))
      .map((item, i) => ({ key: `copy-${i}`, startTime: item.startTime, endTime: item.endTime, label: item.ok ? '' : '重疊', tone: item.ok ? 'ok' : 'bad' }))
  }
  return []
}

function copyTagOf(date: string, copy: CopyModeInfo | null, preview: CalendarPreview | null): CopyTag | null {
  if (!copy) return null
  if (date === copy.sourceDate) return { text: '來源', tone: 'src' }
  if (!copy.targets.includes(date)) return null
  const target = preview?.kind === 'copy' ? preview.targets.find((t) => t.date === date) : undefined
  if (!target || target.total === 0) return { text: '已選', tone: 'part' }
  if (target.ok >= target.total) return { text: `${target.total} 段`, tone: 'ok' }
  if (target.ok > 0) return { text: `${target.ok} 段，有重疊`, tone: 'part' }
  return { text: '重疊', tone: 'bad' }
}

/** 可見範圍：預設 07:00–21:00，有更早或更晚的時段／行程／預覽時往外擴到整點 */
function hourRange(models: DayModel[]): Span {
  let start = DAY_START
  let end = DAY_END
  const take = ({ start: s, end: e }: Span) => {
    start = Math.min(start, Math.floor(s / 60) * 60)
    end = Math.max(end, Math.ceil(e / 60) * 60)
  }
  for (const day of models) {
    for (const slot of day.slots) take(spanOf(slot.startTime, slot.endTime))
    for (const schedule of day.bands) if (!schedule.allDay) take(scheduleSpan(schedule))
    for (const ghost of day.ghosts) take(spanOf(ghost.startTime, ghost.endTime))
    if (day.schedulePreview && !day.schedulePreview.allDay) take(day.schedulePreview.span)
  }
  return { start: Math.max(0, start), end: Math.min(DAY_MINUTES, end) }
}

const COPY_TAG_CLASS: Record<CopyTag['tone'], string> = {
  src: 'bg-ink text-white',
  ok: 'border border-line-strong bg-white text-ink',
  part: 'bg-[#fbf3e0] text-[#8a6116]',
  bad: 'bg-[#fbf0ee] text-vermilion-deep',
}

const BLOCK_TONE_CLASS: Record<ReturnType<typeof slotTone>, string> = {
  open: 'border-[#d9ccb9] bg-[#f3eee6] text-ink',
  full: 'border-[#e3b8b0] bg-[#f8ebe8] text-vermilion-deep',
  closed: 'border-dashed border-line-strong bg-white text-ink-muted',
}

const GHOST_TONE_CLASS: Record<GhostTone, string> = {
  new: 'border-vermilion bg-white text-vermilion-deep',
  ok: 'border-ink bg-white text-ink',
  // 窄欄只顯示開始時間、看不到「重疊」，用淡紅底分辨
  bad: 'border-vermilion bg-[#fbf0ee] text-vermilion',
}

/*
 * 時段與預覽框的版面。週檢視的每一欄是 container，框內文字依欄寬取捨：
 * 欄寬 120px 以上：起訖、剩餘、服務簡稱；92px 以上：起訖、剩餘；更窄（手機約 40px）：只有開始時間。
 */
const BOX_LAYOUT_WIDE = 'inset-x-[3px] flex-row flex-wrap items-baseline gap-x-3 px-2.5 py-1 text-sm leading-[1.35]'
const BOX_LAYOUT_WEEK =
  'inset-x-px flex-col items-start px-[3px] py-px text-[11px] leading-tight @min-[64px]:inset-x-[3px] @min-[64px]:px-[5px] @min-[64px]:py-[2px] @min-[64px]:text-[12.5px] @min-[64px]:leading-[1.35]'
/** 窄欄才顯示（只有開始時間） */
const NARROW_ONLY = '@min-[92px]:hidden'
/** 欄寬足夠才顯示 */
const ROOMY_ONLY = 'hidden @min-[92px]:block'
const SERVICES_ONLY = 'hidden @min-[120px]:block'

export function TimeGridView({
  days,
  today,
  slots,
  schedules,
  selectedDate,
  selectedSlotId,
  selectedScheduleId,
  panelMode,
  preview,
  copy,
  nowMinutes,
  onPickDay,
  onOpenSlot,
  onOpenSchedule,
  onTimeClick,
  onQuickAdd,
}: TimeGridViewProps) {
  const wide = days.length === 1
  const hourPx = wide ? 64 : 48
  const copying = copy !== null
  const hoverOff = copying || panelMode === 'copy' || panelMode === 'batch'
  const [hover, setHover] = useState<{ date: string; minute: number } | null>(null)
  const longPress = useLongPress()

  const models = useMemo<DayModel[]>(() => {
    const slotPreview = slotPreviewOf(preview, slots)
    const schedulePreview = schedulePreviewOf(preview, schedules)
    const hiddenSlotId = slotPreview?.slotId ?? null
    const hiddenScheduleId = schedulePreview?.scheduleId ?? null
    return days.map((date) => {
      const daySchedules = schedules.filter((s) => s.date === date).sort(bySchedule)
      return {
        date,
        past: date < today,
        slots: slots.filter((s) => s.date === date && s.id !== hiddenSlotId).sort(byStart),
        schedules: daySchedules,
        bands: daySchedules.filter((s) => s.id !== hiddenScheduleId),
        ghosts: ghostsOn(date, preview, slotPreview),
        schedulePreview:
          schedulePreview && schedulePreview.date === date
            ? schedulePreview.allDay
              ? { allDay: true, span: { start: 0, end: DAY_MINUTES }, label: '整天' }
              : {
                  allDay: false,
                  span: spanOf(schedulePreview.startTime ?? '', schedulePreview.endTime ?? ''),
                  label: `${schedulePreview.startTime}–${schedulePreview.endTime}`,
                }
            : null,
      }
    })
  }, [days, today, slots, schedules, preview])

  const range = hourRange(models)
  const height = ((range.end - range.start) / 60) * hourPx
  /** 時刻欄寬 --tg-gutter：容器窄時 40px、480px 以上 56px；每天一欄平分其餘寬度 */
  const gridColumns: CSSProperties = { gridTemplateColumns: `var(--tg-gutter) repeat(${days.length}, minmax(0, 1fr))` }
  const boxLayout = wide ? BOX_LAYOUT_WIDE : BOX_LAYOUT_WEEK

  const yOf = (minute: number) => ((minute - range.start) / 60) * hourPx
  /** 時段與預覽框：上下各留 1px，太短的也至少 20px 高，看得到文字 */
  const boxStyle = ({ start, end }: Span): CSSProperties => ({
    top: yOf(start) + 1,
    height: Math.max(20, ((end - start) / 60) * hourPx - 2),
  })
  /** 行程底色：與格線對齊，涵蓋整段時間 */
  const bandStyle = ({ start, end }: Span): CSSProperties => {
    const top = Math.max(0, yOf(start))
    return { top, height: Math.max(0, Math.min(height, yOf(end)) - top) }
  }

  /** 指標位置換成分鐘（不取整），限制在可見範圍內 */
  const minuteAt = (column: HTMLElement, clientY: number): number => {
    const offset = clientY - column.getBoundingClientRect().top
    const minute = range.start + (offset / hourPx) * 60
    return Math.min(Math.max(minute, range.start), range.end - 1)
  }
  const cellStart = (minute: number) => Math.min(Math.floor(minute / CELL) * CELL, range.end - CELL)
  const scheduleAt = (day: DayModel, minute: number) =>
    // 後畫的在上層：找最後一個涵蓋這個時間的行程
    [...day.bands].reverse().find((s) => {
      const span = scheduleSpan(s)
      return span.start <= minute && minute < span.end
    })

  function handleColumnClick(day: DayModel, event: MouseEvent<HTMLDivElement>) {
    if (copying) {
      onPickDay(day.date)
      return
    }
    const minute = minuteAt(event.currentTarget, event.clientY)
    const schedule = scheduleAt(day, minute)
    if (schedule) {
      onOpenSchedule(schedule.id, day.date)
      return
    }
    if (day.past) return
    onTimeClick(day.date, fromMin(cellStart(minute)))
  }

  /**
   * 點兩下（觸控：長按）的位置可以快速新增時回傳開始時間（30 分鐘為單位），否則 null：
   * 要在空白時間上（不是時段、行程底色），不在行程範圍內，不是過去的日期，也不在複製模式。
   */
  function quickAddStart(day: DayModel, event: { target: EventTarget; currentTarget: HTMLElement; clientY: number }): string | null {
    if (!onQuickAdd || copying || day.past || event.target !== event.currentTarget) return null
    const minute = minuteAt(event.currentTarget, event.clientY)
    if (scheduleAt(day, minute)) return null
    return fromMin(cellStart(minute))
  }

  function handleColumnDoubleClick(day: DayModel, event: MouseEvent<HTMLDivElement>) {
    const startTime = quickAddStart(day, event)
    if (startTime) onQuickAdd?.({ date: day.date, startTime, x: event.clientX, y: event.clientY })
  }

  function quickAddOnLongPress(day: DayModel, event: PointerEvent<HTMLElement>) {
    const startTime = quickAddStart(day, event)
    if (!startTime || !onQuickAdd) return null
    return (point: LongPressPoint) => onQuickAdd({ date: day.date, startTime, ...point })
  }

  function handlePointerMove(day: DayModel, event: PointerEvent<HTMLDivElement>) {
    const onEmpty = event.target === event.currentTarget
    if (hoverOff || day.past || !onEmpty || event.pointerType === 'touch') {
      setHover(null)
      return
    }
    const minute = minuteAt(event.currentTarget, event.clientY)
    if (scheduleAt(day, minute)) {
      setHover(null)
      return
    }
    const cell = cellStart(minute)
    setHover((prev) => (prev && prev.date === day.date && prev.minute === cell ? prev : { date: day.date, minute: cell }))
  }

  const hours: number[] = []
  for (let m = range.start; m < range.end; m += 60) hours.push(m)

  return (
    <div className="@container">
      {/*
       * 週檢視七欄跟著容器縮放，手機（約 40px 一欄）也能一次看到整週；只有容器窄於 300px 時才左右捲動。
       * 不捲動時不建立捲動容器，日期列才能黏在畫面頂端（手機與平板貼在後台頂列下方）；
       * 捲動時日期列在捲動容器內，top 保持 0，不會往下偏移蓋住內容。
       */}
      <div className={`border border-line bg-white ${wide ? '' : 'overflow-x-auto @min-[302px]:overflow-visible'}`}>
        <div
          role="group"
          aria-label={wide ? '日檢視' : '週檢視'}
          className={`[--tg-gutter:40px] @min-[480px]:[--tg-gutter:56px] ${wide ? '' : 'min-w-[300px]'}`}
        >
          {/* 日期列 */}
          <div className={`sticky z-[6] grid ${wide ? 'top-14 lg:top-0' : 'top-0 @min-[302px]:max-lg:top-14'}`} style={gridColumns}>
            <div className="border-b border-line bg-paper-2" />
            {models.map((day) => {
              const parts = dateParts(day.date)
              const isToday = day.date === today
              const tag = copyTagOf(day.date, copy, preview)
              const isSource = copying && day.date === copy.sourceDate
              const isTarget = copying && copy.targets.includes(day.date)
              const selected = !copying && day.date === selectedDate
              const stateClass = isTarget
                ? 'bg-[#fff6f4] shadow-[inset_0_-3px_0_var(--color-vermilion)]'
                : isSource
                  ? 'bg-paper-2 shadow-[inset_0_-3px_0_var(--color-ink)]'
                  : selected
                    ? 'bg-[#fbf3f1] shadow-[inset_0_-3px_0_var(--color-vermilion)]'
                    : 'bg-paper-2'
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => onPickDay(day.date)}
                  aria-pressed={copying ? isTarget : selected}
                  data-day={day.date}
                  className={`flex min-w-0 flex-col items-center gap-0.5 border-b border-l border-line px-1 py-[5px] text-[13px] leading-[1.25] transition-colors hover:bg-paper-3 motion-reduce:transition-none ${
                    day.past ? 'text-ink-muted' : 'text-ink-soft'
                  } ${stateClass}`}
                >
                  <span className="sr-only">{`${formatDate(day.date)}${isToday ? '（今天）' : ''}`}</span>
                  {wide ? (
                    <span aria-hidden="true" className={`py-1 text-base tabular-nums ${isToday ? 'font-medium text-vermilion' : 'text-ink'}`}>
                      {`${parts.month} 月 ${parts.day} 日（${parts.weekday}）`}
                    </span>
                  ) : (
                    <>
                      <span aria-hidden="true">週{parts.weekday}</span>
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full text-lg font-medium tabular-nums ${
                          isToday ? 'bg-vermilion text-white' : 'text-ink'
                        }`}
                      >
                        {parts.day}
                      </span>
                    </>
                  )}
                  {tag && (
                    <span data-copy-tag={tag.tone} className={`max-w-full rounded-[2px] px-1 text-center text-xs leading-5 font-medium ${COPY_TAG_CLASS[tag.tone]}`}>
                      {tag.text}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* 行程列：整天與有時間的內部行程 */}
          <div className="grid" style={gridColumns}>
            <div className="border-b border-line bg-paper-2 pt-1 pr-1 text-right text-[11px] leading-[1.3] text-ink-muted @min-[480px]:pr-1.5">行程</div>
            {models.map((day) => (
              <div key={day.date} className="flex min-h-[30px] min-w-0 flex-col gap-0.5 border-b border-l border-line border-b-line-strong p-[3px]">
                {day.schedules.map((schedule) => (
                  <button
                    key={schedule.id}
                    type="button"
                    onClick={() => onOpenSchedule(schedule.id, day.date)}
                    title={schedule.allDay ? `${schedule.title}（整天）` : `${schedule.startTime}–${schedule.endTime} ${schedule.title}`}
                    className={`block w-full truncate rounded-[2px] bg-[#e9eef4] px-[5px] text-left text-[12.5px] leading-[21px] text-[#3f5266] tabular-nums hover:brightness-[.96] ${
                      schedule.id === selectedScheduleId ? 'outline-2 outline-offset-1 outline-vermilion' : ''
                    }`}
                  >
                    <span className="sr-only">{schedule.allDay ? '內部行程，整天：' : `內部行程，${schedule.startTime}–${schedule.endTime}：`}</span>
                    {!schedule.allDay && <span aria-hidden="true">{schedule.startTime} </span>}
                    {schedule.title}
                  </button>
                ))}
              </div>
            ))}
          </div>

          {/* 時間軸 */}
          <div className="grid" style={gridColumns}>
            <div aria-hidden="true" data-hours="" className="relative" style={{ height }}>
              {hours.map((m) => (
                <span key={m} className="absolute right-1 mt-[3px] text-[11px] leading-none text-ink-muted tabular-nums @min-[480px]:right-1.5" style={{ top: yOf(m) }}>
                  {fromMin(m)}
                </span>
              ))}
            </div>
            {models.map((day) => {
              const isTarget = copying && copy.targets.includes(day.date)
              const selected = !copying && day.date === selectedDate
              const columnBg = isTarget ? 'bg-[#fff6f4]' : day.past ? 'bg-[#fbf9f6]' : selected ? 'bg-[#fffaf8]' : ''
              const cursor = copying ? 'cursor-copy' : day.past ? 'cursor-default' : 'cursor-cell'
              const showHover = hover && hover.date === day.date && !hoverOff && !day.past
              // select-none 與 -webkit-touch-callout：點兩下、長按時不選取文字，也不跳出系統的長按選單
              return (
                <div
                  key={day.date}
                  role="group"
                  aria-label={formatDate(day.date)}
                  data-day={day.date}
                  data-past={day.past || undefined}
                  className={`@container relative min-w-0 border-l border-line select-none [-webkit-touch-callout:none] ${columnBg} ${cursor}`}
                  style={{
                    height,
                    backgroundImage: 'linear-gradient(var(--color-line) 1px, transparent 1px), linear-gradient(#f3eee7 1px, transparent 1px)',
                    backgroundSize: `100% ${hourPx}px, 100% ${hourPx / 2}px`,
                  }}
                  onClick={(event) => handleColumnClick(day, event)}
                  onDoubleClick={(event) => handleColumnDoubleClick(day, event)}
                  {...longPress((event) => quickAddOnLongPress(day, event))}
                  onPointerMove={(event) => handlePointerMove(day, event)}
                  onPointerLeave={() => setHover(null)}
                >
                  {day.bands.map((schedule) => (
                    <div
                      key={schedule.id}
                      aria-hidden="true"
                      data-band={schedule.allDay ? 'all-day' : 'timed'}
                      data-schedule-id={schedule.id}
                      title={schedule.title}
                      className={`absolute inset-x-0 z-[1] ${copying ? 'cursor-copy' : 'cursor-pointer'} ${
                        schedule.id === selectedScheduleId ? 'bg-[rgb(109_134_163/0.2)]' : schedule.allDay ? 'bg-[rgb(109_134_163/0.08)]' : 'bg-[rgb(109_134_163/0.11)]'
                      }`}
                      style={bandStyle(scheduleSpan(schedule))}
                      onClick={(event) => {
                        event.stopPropagation()
                        if (copying) onPickDay(day.date)
                        else onOpenSchedule(schedule.id, day.date)
                      }}
                    />
                  ))}

                  {day.schedulePreview && (
                    <div
                      data-preview="schedule"
                      className="pointer-events-none absolute inset-x-0 z-[1] truncate border border-dashed border-[#6d86a3] bg-[rgb(109_134_163/0.16)] px-1 text-[11px] leading-5 text-[#3f5266] tabular-nums @min-[64px]:px-1.5 @min-[64px]:text-[12px]"
                      style={bandStyle(day.schedulePreview.span)}
                    >
                      {day.schedulePreview.label}
                    </div>
                  )}

                  {day.slots.map((slot) => {
                    const tone = slotTone(slot)
                    const span = spanOf(slot.startTime, slot.endTime)
                    const tall = ((span.end - span.start) / 60) * hourPx >= 54
                    const selectedSlot = slot.id === selectedSlotId
                    const strike = tone === 'closed' ? 'line-through' : ''
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        data-slot-id={slot.id}
                        data-tone={tone}
                        aria-label={`${slot.startTime}–${slot.endTime}，${remainLabel(slot, true)}`}
                        title={slot.services.map((s) => s.name).join('、') || undefined}
                        onClick={(event) => {
                          event.stopPropagation()
                          if (copying) onPickDay(day.date)
                          else onOpenSlot(slot.id, day.date)
                        }}
                        className={`absolute flex overflow-hidden rounded-[2px] border text-left hover:brightness-[.97] focus-visible:z-[3] ${boxLayout} ${BLOCK_TONE_CLASS[tone]} ${
                          selectedSlot ? 'z-[3] shadow-[0_2px_10px_rgba(0,0,0,.15)] outline-2 outline-offset-1 outline-vermilion' : 'z-[2]'
                        }`}
                        style={boxStyle(span)}
                      >
                        <span className={`font-medium tabular-nums ${NARROW_ONLY} ${strike}`}>{slot.startTime}</span>
                        <span className={`font-medium tabular-nums ${ROOMY_ONLY} ${strike}`}>{`${slot.startTime}–${slot.endTime}`}</span>
                        <span className={ROOMY_ONLY}>{remainLabel(slot, wide)}</span>
                        {(wide || tall) && slot.services.length > 0 && (
                          <span className={`max-w-full truncate opacity-90 ${SERVICES_ONLY} ${wide ? 'text-[13.5px]' : 'text-xs'}`}>
                            {slot.services.map((s) => serviceShort(s.name)).join('・')}
                          </span>
                        )}
                      </button>
                    )
                  })}

                  {day.ghosts.map((ghost) => (
                    <div
                      key={ghost.key}
                      data-preview={ghost.tone}
                      className={`pointer-events-none absolute z-[4] flex overflow-hidden rounded-[2px] border border-dashed text-left ${boxLayout} ${GHOST_TONE_CLASS[ghost.tone]}`}
                      style={boxStyle(spanOf(ghost.startTime, ghost.endTime))}
                    >
                      <span className={`font-medium tabular-nums ${NARROW_ONLY}`}>{ghost.startTime}</span>
                      <span className={`font-medium tabular-nums ${ROOMY_ONLY}`}>{`${ghost.startTime}–${ghost.endTime}`}</span>
                      {ghost.label && <span className={ROOMY_ONLY}>{ghost.label}</span>}
                    </div>
                  ))}

                  {showHover && (
                    <div
                      aria-hidden="true"
                      data-hover-ghost=""
                      className="pointer-events-none absolute inset-x-px z-[1] overflow-hidden rounded-[2px] border border-dashed border-vermilion bg-white/85 px-1 py-px text-xs whitespace-nowrap text-vermilion-deep tabular-nums @min-[64px]:inset-x-[3px] @min-[64px]:px-1.5"
                      style={{ top: yOf(hover.minute) + 1, height: hourPx / 2 - 2 }}
                    >
                      ＋<span className="hidden @min-[64px]:inline">{` ${fromMin(hover.minute)}`}</span>
                    </div>
                  )}

                  {day.date === today && nowMinutes >= range.start && nowMinutes <= range.end && (
                    <div aria-hidden="true" data-now="" className="pointer-events-none absolute inset-x-0 z-[5] h-0.5 bg-vermilion" style={{ top: yOf(nowMinutes) }}>
                      <span className="absolute -top-[3px] -left-1 size-2 rounded-full bg-vermilion" />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
