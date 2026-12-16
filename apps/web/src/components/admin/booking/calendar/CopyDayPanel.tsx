import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import { ApiError } from '../../../../lib/api/errors'
import { addDays, dateParts, diffDays, taipeiToday } from '../../../../lib/date'
import { useBulkDeleteSlots, useCopySlot, useSlotList, useSlotsCopyPreview } from '../../../../hooks/admin/booking/useSlots'
import { useInternalScheduleList } from '../../../../hooks/admin/booking/useInternalSchedules'
import type { AdminSlot, InternalSchedule, SlotCopyItem, SlotCopyResult } from '../../../../hooks/admin/booking/types'
import { bookingErrorMessage } from '../bookingErrors'
import { monthOf, shiftMonth } from '../slotUtils'
import { formatMonthDay } from './daySummary'
import { FIELD_CLASS } from './TimeSelect'
import type { CalendarPreview, CopyDayPanelProps, PanelHost } from './types'

/*
 * 複製這一天：把來源日期的時段（全部或勾選的幾個）貼到多個日期。
 * 目標日期由工作區持有（複製模式下點日曆會切換選取），面板提供快速選日期的按鈕，
 * 並以後端預覽（dryRun）顯示每天能建立幾段；重疊的不會建立。
 */

/** 與 API 的 SLOT_COPY_MAX_SOURCES 相同 */
const MAX_SOURCES = 50
/** 與 API 的 SLOT_COPY_MAX_TARGET_DATES 相同 */
const MAX_DATES = 62
/** 與 API 一次複製最多產生的時段數相同 */
const MAX_ITEMS = 500
/** 明細查詢時段與內部行程的區間上限（起訖相差的天數；API 一次最多 93 天） */
const MAX_LOOKUP_DAYS = 92
/** 自訂期間最長天數 */
const MAX_RANGE_DAYS = 120
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const
/** 自訂期間預設的星期：週一以外 */
const DEFAULT_WEEKDAYS = [0, 2, 3, 4, 5, 6]
const NO_DATES: string[] = []

const LINK_BUTTON = 'text-[0.9375rem] text-ink underline decoration-gold underline-offset-4 hover:text-vermilion hover:decoration-vermilion'

/** 12/29（二） */
function shortDate(iso: string): string {
  const { month, day, weekday } = dateParts(iso)
  return `${month}/${day}（${weekday}）`
}

function weekdayOf(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay()
}

function byStart(a: AdminSlot, b: AdminSlot): number {
  return a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id)
}

/** 從 from 到 to（含）的每一天 */
function datesBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

interface TargetRow {
  date: string
  /** 這天的預覽；null 表示還在檢查 */
  items: SlotCopyItem[] | null
}

function rowStatus(items: SlotCopyItem[]): { text: string; tone: string } {
  const total = items.length
  const ok = items.filter((item) => item.status === 'READY').length
  const past = items.filter((item) => item.status === 'INVALID').length
  if (ok === total) return { text: `${total} 段`, tone: 'text-ink' }
  if (ok === 0) return { text: past === total ? '全部不能建立' : '全部重疊', tone: 'text-vermilion' }
  return { text: `${ok} 段，${total - ok} 段${past > 0 ? '不能建立' : '重疊'}`, tone: 'text-ink-soft' }
}

/** 這些日期上的既有時段與內部行程（以 id 查），用來寫出跟誰重疊 */
interface ConflictLookup {
  slots: ReadonlyMap<string, AdminSlot>
  schedules: ReadonlyMap<string, InternalSchedule>
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined
}

/** 「跟 09:30–10:30 重疊」「跟內部行程「法會籌備」重疊」：數字前後留空白 */
function overlapWith(names: string[]): string {
  const list = names.join('、')
  const before = /^\d/.test(list) ? ' ' : ''
  const after = /\d$/.test(list) ? ' ' : ''
  return `跟${before}${list}${after}重疊`
}

function problemLine(item: SlotCopyItem, lookup: ConflictLookup): string {
  const time = `${item.startTime}–${item.endTime}`
  if (item.status === 'CONFLICT') {
    const slots = item.conflictSlotIds.map((slotId) => lookup.slots.get(slotId))
    const schedules = item.conflictScheduleIds.map((scheduleId) => lookup.schedules.get(scheduleId))
    if (slots.length + schedules.length > 0 && slots.every(isDefined) && schedules.every(isDefined)) {
      const names = [
        ...slots.map((slot) => `${slot.startTime}–${slot.endTime}`),
        ...schedules.map((schedule) => `內部行程「${schedule.title}」${schedule.allDay ? '（整天）' : ''}`),
      ]
      return `${time} ${overlapWith(names)}`
    }
  }
  // 查不到對象（例如本次複製的其他時段）時用後端的說明，去掉重複的日期
  const message = (item.message ?? '不能建立').replace(/\d{4}-\d{2}-\d{2}\s*/g, '')
  return `${time} ${message}`
}

function problemText(items: SlotCopyItem[], lookup: ConflictLookup): string {
  return items
    .filter((item) => item.status !== 'READY' && item.status !== 'CREATED')
    .map((item) => problemLine(item, lookup))
    .join('；')
}

/** 回到這天（左）與關閉（右）：與其他面板相同的標題列 */
function PanelHead({ host, date }: { host: PanelHost; date: string }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-2">
      <button type="button" onClick={() => host.open({ mode: 'day', date })} className="py-1.5 text-ink-soft hover:text-vermilion">
        ‹ {formatMonthDay(date)}
      </button>
      <button
        type="button"
        onClick={() => host.close()}
        aria-label="關閉編輯區"
        className="flex size-9 shrink-0 items-center justify-center text-[1.375rem] text-ink-muted hover:text-ink"
      >
        ×
      </button>
    </div>
  )
}

export function CopyDayPanel(props: CopyDayPanelProps) {
  // 換來源（另一天或另一組時段）時整個面板重新開始
  const { date, slotIds } = props.state
  return <CopyDayBody key={`${date}|${slotIds?.join(',') ?? ''}`} {...props} />
}

function CopyDayBody({ host, state, targets, onTargetsChange, onResultShown }: CopyDayPanelProps) {
  const id = useId()
  const source = state.date
  const today = taipeiToday()
  // 「之後」從來源與今天較晚的那天算起
  const base = source > today ? source : today
  const weekday = WEEKDAYS[weekdayOf(source)]

  const hostRef = useRef<PanelHost>(host)
  useEffect(() => {
    hostRef.current = host
  })

  const dayQuery = useSlotList({ from: source, to: source })
  const daySlots = useMemo(() => (dayQuery.data ?? []).filter((slot) => slot.date === source).sort(byStart), [dayQuery.data, source])

  // null：這天全部的時段
  const [picked, setPicked] = useState<string[] | null>(state.slotIds ?? null)
  const [showSources, setShowSources] = useState(Boolean(state.slotIds))
  const sources = useMemo(() => (picked === null ? daySlots : daySlots.filter((slot) => picked.includes(slot.id))), [daySlots, picked])
  const sourceIds = useMemo(() => sources.map((slot) => slot.id), [sources])

  // 本月還沒排的日子：需要這個月的時段
  const month = monthOf(base)
  const monthEnd = addDays(`${shiftMonth(month, 1)}-01`, -1)
  const monthQuery = useSlotList({ from: `${month}-01`, to: monthEnd })

  const [showRange, setShowRange] = useState(false)
  const [rangeFrom, setRangeFrom] = useState(() => addDays(base, 1))
  const [rangeTo, setRangeTo] = useState(() => addDays(base, 14))
  const [weekdays, setWeekdays] = useState<number[]>(DEFAULT_WEEKDAYS)
  const [error, setError] = useState('')
  const [showDetail, setShowDetail] = useState(false)
  const [result, setResult] = useState<SlotCopyResult | null>(null)

  const copy = useCopySlot()
  const bulkDelete = useBulkDeleteSlots()

  const sortedTargets = useMemo(() => [...new Set(targets)].sort(), [targets])
  // 結果畫面時使用者在日曆上又點了日期：回到選日期的畫面（建立成功時目標日期已清空）
  if (result !== null && sortedTargets.length > 0) setResult(null)
  const tooManySources = sourceIds.length > MAX_SOURCES
  const tooManyDates = sortedTargets.length > MAX_DATES
  const tooManyItems = sourceIds.length * sortedTargets.length > MAX_ITEMS
  const preview = useSlotsCopyPreview(sourceIds, tooManySources || tooManyDates || tooManyItems ? NO_DATES : sortedTargets)

  // 結果畫面出現／離開時告訴工作區（收起上方的選日期說明）
  const onResultShownRef = useRef(onResultShown)
  useEffect(() => {
    onResultShownRef.current = onResultShown
  })
  const showingResult = result !== null
  useEffect(() => {
    onResultShownRef.current?.(showingResult)
  }, [showingResult])
  useEffect(() => () => onResultShownRef.current?.(false), [])

  // 每天的預覽：沿用上一次查詢中這天的結果（來源相同時仍正確），新加入的日期顯示檢查中
  const rows = useMemo<TargetRow[]>(() => {
    const ids = new Set(sourceIds)
    const items = preview.data?.items ?? []
    return sortedTargets.map((date) => {
      const forDate = items.filter((item) => item.targetDate === date)
      const known = ids.size > 0 && forDate.length === ids.size && forDate.every((item) => ids.has(item.sourceSlotId))
      return { date, items: known ? forDate : null }
    })
  }, [preview.data, sortedTargets, sourceIds])

  // 明細：查目標日期上的時段與內部行程，寫出跟誰重疊（API 一次最多查 93 天）
  const lookupFrom = sortedTargets[0] ?? source
  const lookupTo = sortedTargets.at(-1) ?? source
  const lookupEnabled = showDetail && sortedTargets.length > 0 && diffDays(lookupFrom, lookupTo) < MAX_LOOKUP_DAYS
  const targetSlots = useSlotList({ from: lookupFrom, to: lookupTo }, { enabled: lookupEnabled })
  const targetSchedules = useInternalScheduleList({ from: lookupFrom, to: lookupTo }, { enabled: lookupEnabled })
  const lookup = useMemo<ConflictLookup>(
    () => ({
      slots: new Map((targetSlots.data ?? []).map((slot) => [slot.id, slot])),
      schedules: new Map((targetSchedules.data ?? []).map((schedule) => [schedule.id, schedule])),
    }),
    [targetSlots.data, targetSchedules.data],
  )

  const allKnown = rows.length > 0 && rows.every((row) => row.items !== null)
  const readyCount = rows.reduce((sum, row) => sum + (row.items?.filter((item) => item.status === 'READY').length ?? 0), 0)
  const overlapDays = rows.filter((row) => row.items?.some((item) => item.status === 'CONFLICT')).length
  const pastCount = rows.reduce((sum, row) => sum + (row.items?.filter((item) => item.status === 'INVALID').length ?? 0), 0)

  const limitError = tooManySources
    ? `一次最多複製 ${MAX_SOURCES} 個時段，請按「選擇時段」挑選`
    : tooManyDates
    ? `一次最多 ${MAX_DATES} 天`
    : tooManyItems
      ? `一次最多建立 ${MAX_ITEMS} 個時段，請減少日期或時段`
      : ''
  const canSubmit = allKnown && readyCount > 0 && !copy.isPending && !limitError

  // 日曆上的複製標記
  const calendarPreview: CalendarPreview = {
    kind: 'copy',
    sourceDate: source,
    targets: rows.map((row) => ({
      date: row.date,
      ok: row.items?.filter((item) => item.status === 'READY').length ?? 0,
      total: row.items?.length ?? 0,
      items: (row.items ?? []).map((item) => ({ startTime: item.startTime, endTime: item.endTime, ok: item.status === 'READY' })),
    })),
  }
  const previewKey = JSON.stringify(calendarPreview)
  useEffect(() => {
    hostRef.current.setPreview(JSON.parse(previewKey) as CalendarPreview)
  }, [previewKey])

  // 選日期不算未儲存的變更：結束複製、Esc、換頁都直接離開（同草稿）
  useEffect(
    () => () => {
      hostRef.current.setPreview(null)
      hostRef.current.setDirty(false)
    },
    [],
  )

  const resultTitleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (result) resultTitleRef.current?.focus()
  }, [result])

  function backToDay() {
    host.open({ mode: 'day', date: source })
  }

  function addTargets(list: string[]) {
    const valid = list.filter((date) => date >= today && date !== source)
    if (valid.length === 0) {
      setError('沒有可以加入的日期')
      return
    }
    const next = new Set(sortedTargets)
    for (const date of valid) next.add(date)
    if (next.size > MAX_DATES) {
      setError(`一次最多 ${MAX_DATES} 天`)
      return
    }
    if (next.size === sortedTargets.length) {
      setError('這些日期已經選了')
      return
    }
    setError('')
    copy.reset()
    onTargetsChange([...next].sort())
  }

  /** 來源之後第一個同一星期幾（跳過今天以前） */
  function nextSameWeekday(): string {
    let date = addDays(source, 7)
    while (date <= today) date = addDays(date, 7)
    return date
  }

  function addNextWeek() {
    addTargets([nextSameWeekday()])
  }

  function addFourWeeks() {
    const first = nextSameWeekday()
    addTargets([0, 1, 2, 3].map((i) => addDays(first, i * 7)))
  }

  function addEmptyDays() {
    const start = addDays(base, 1)
    const busy = new Set((monthQuery.data ?? []).map((slot) => slot.date))
    const list = start > monthEnd ? [] : datesBetween(start, monthEnd).filter((date) => !busy.has(date))
    if (list.length === 0) {
      setError('本月沒有還沒排的日子')
      return
    }
    addTargets(list)
  }

  function addRange() {
    if (!rangeFrom || !rangeTo) return setError('請選擇起日和迄日')
    if (rangeTo < rangeFrom) return setError('迄日要在起日之後')
    if (weekdays.length === 0) return setError('請選星期幾')
    if (diffDays(rangeFrom, rangeTo) > MAX_RANGE_DAYS) return setError('期間太長')
    addTargets(datesBetween(rangeFrom, rangeTo).filter((date) => weekdays.includes(weekdayOf(date))))
  }

  function toggleWeekday(index: number) {
    setWeekdays((current) => (current.includes(index) ? current.filter((i) => i !== index) : [...current, index].sort((a, b) => a - b)))
  }

  function toggleSource(slotId: string) {
    const current = picked ?? daySlots.map((slot) => slot.id)
    setPicked(current.includes(slotId) ? current.filter((x) => x !== slotId) : [...current, slotId])
  }

  function removeTarget(date: string) {
    onTargetsChange(sortedTargets.filter((d) => d !== date))
  }

  function clearTargets() {
    setError('')
    setShowDetail(false)
    onTargetsChange([])
  }

  async function undoCreate(createdIds: string[]) {
    const outcome = await bulkDelete.mutateAsync(createdIds)
    const inUse = outcome.skipped.filter((item) => item.reason === 'IN_USE').length
    if (inUse > 0) {
      const deleted = outcome.deletedIds.length
      throw new ApiError({
        status: 409,
        code: 'SLOT_IN_USE',
        message: `${deleted > 0 ? `已刪除 ${deleted} 個時段；` : ''}${inUse} 個時段已有預約紀錄，沒有刪除`,
      })
    }
  }

  function submit() {
    if (!canSubmit) return
    copy.mutate(
      { sourceSlotIds: sourceIds, targetDates: sortedTargets, dryRun: false },
      {
        onSuccess: (data) => {
          setResult(data)
          setShowDetail(false)
          setError('')
          onTargetsChange([])
          const createdIds = data.items.flatMap((item) => (item.createdSlotId ? [item.createdSlotId] : []))
          if (createdIds.length > 0) {
            hostRef.current.notify(`已建立 ${createdIds.length} 個時段`, { undo: () => undoCreate(createdIds) })
          }
        },
      },
    )
  }

  function copyAgain() {
    setResult(null)
    copy.reset()
    onTargetsChange([])
  }

  if (result) return <CopyResultView host={host} date={source} result={result} titleRef={resultTitleRef} onDone={backToDay} onAgain={copyAgain} />

  const shownError = error || limitError
  let summary: string
  if (sourceIds.length === 0) summary = `已選 ${rows.length} 天；沒有選時段`
  else if (allKnown) {
    summary = `已選 ${rows.length} 天，共 ${readyCount} 個時段`
    if (overlapDays > 0) summary += `；其中 ${overlapDays} 天有時間重疊，重疊的不會建立`
    if (pastCount > 0) summary += `；${pastCount} 個時段時間已過，不會建立`
  } else if (preview.isError || limitError) summary = `已選 ${rows.length} 天`
  else summary = `已選 ${rows.length} 天，正在檢查時間`

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col">
      <PanelHead host={host} date={source} />
      <h2 id={`${id}-title`} tabIndex={-1} className="text-xl leading-snug font-medium focus:outline-none">
        複製 {shortDate(source)}
      </h2>

      {dayQuery.isError ? (
        <p role="alert" className="mt-1 text-ink-soft">
          無法載入這天的時段：{bookingErrorMessage(dayQuery.error)}
          <button type="button" onClick={() => void dayQuery.refetch()} className={`${LINK_BUTTON} ml-2`}>
            重試
          </button>
        </p>
      ) : dayQuery.data === undefined ? (
        <p role="status" className="mt-1 text-ink-muted">
          正在載入時段
        </p>
      ) : daySlots.length === 0 ? (
        <p className="mt-1 text-ink-soft">這天沒有時段</p>
      ) : (
        <p className="mt-1 text-ink-soft">
          {sources.length > 0 ? `${sources.length} 個時段：${sources.map((slot) => slot.startTime).join('、')}` : '沒有選時段'}
          <button
            type="button"
            onClick={() => setShowSources((open) => !open)}
            aria-expanded={showSources}
            aria-controls={`${id}-sources`}
            className={`${LINK_BUTTON} ml-3`}
          >
            {showSources ? '收起' : '選擇時段'}
          </button>
        </p>
      )}

      {showSources && daySlots.length > 0 && (
        <div id={`${id}-sources`} role="group" aria-label="要複製的時段" className="mt-2 grid gap-1.5">
          {daySlots.map((slot) => (
            <label
              key={slot.id}
              className="flex cursor-pointer items-start gap-2.5 rounded-[2px] border border-line px-2.5 py-1.5 has-[:checked]:border-vermilion"
            >
              <input
                type="checkbox"
                checked={sourceIds.includes(slot.id)}
                onChange={() => toggleSource(slot.id)}
                className="mt-1 size-[18px] shrink-0 accent-vermilion"
              />
              <span>
                <span className="font-medium tabular-nums">
                  {slot.startTime}–{slot.endTime}
                </span>
                {`　名額 ${slot.capacity}${slot.isOpen ? '' : '，關閉'}`}
                <span className="block text-[0.8125rem] text-ink-muted">
                  {slot.services.map((service) => service.name).join('、')}
                  {slot.internalNote ? `　${slot.internalNote}` : ''}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}

      <p className="mt-1 text-sm text-ink-muted">服務、名額和說明會一起複製，預約不會。</p>

      <h3 className="mt-4 mb-2 font-medium">貼到</h3>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={addNextWeek} className="btn btn-outline btn-sm">
          下週{weekday}
        </button>
        <button type="button" onClick={addFourWeeks} className="btn btn-outline btn-sm">
          之後 4 週的週{weekday}
        </button>
        <button type="button" onClick={addEmptyDays} disabled={monthQuery.data === undefined} className="btn btn-outline btn-sm">
          本月還沒排的日子
        </button>
        <button
          type="button"
          onClick={() => setShowRange((open) => !open)}
          aria-expanded={showRange}
          aria-controls={`${id}-range`}
          className="btn btn-outline btn-sm aria-expanded:bg-ink aria-expanded:text-paper"
        >
          自訂期間
        </button>
      </div>

      {showRange && (
        <div id={`${id}-range`} className="mt-2 flex flex-col gap-2 text-[0.9375rem]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="w-40">
              <input
                type="date"
                aria-label="起日"
                min={today}
                value={rangeFrom}
                onChange={(event) => setRangeFrom(event.target.value)}
                className={FIELD_CLASS}
              />
            </span>
            到
            <span className="w-40">
              <input
                type="date"
                aria-label="迄日"
                min={today}
                value={rangeTo}
                onChange={(event) => setRangeTo(event.target.value)}
                className={FIELD_CLASS}
              />
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            每週
            <span role="group" aria-label="星期幾" className="inline-flex gap-0.5">
              {WEEKDAYS.map((label, index) => (
                <label key={label} className="cursor-pointer">
                  <input
                    type="checkbox"
                    checked={weekdays.includes(index)}
                    onChange={() => toggleWeekday(index)}
                    aria-label={`星期${label}`}
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className="inline-flex size-8 items-center justify-center rounded-[2px] border border-line-strong bg-white text-sm peer-checked:border-ink peer-checked:bg-ink peer-checked:text-paper peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-vermilion"
                  >
                    {label}
                  </span>
                </label>
              ))}
            </span>
            <button type="button" onClick={addRange} className="btn btn-outline btn-sm">
              加入
            </button>
          </div>
        </div>
      )}

      {shownError && (
        <p role="alert" className="mt-2 text-sm text-vermilion">
          {shownError}
        </p>
      )}

      {/* 播報區一直存在（還沒選日期時是空的），第一次選日期的摘要才會被讀出 */}
      <div className={rows.length > 0 ? 'mt-3 border border-line bg-paper px-3 py-2.5' : undefined}>
        <p role="status" className={rows.length > 0 ? 'text-[0.9375rem]' : 'sr-only'}>
          {rows.length > 0 ? summary : ''}
        </p>
        {rows.length > 0 && (
          <>
            {preview.isError && !allKnown && !limitError && (
              <p role="alert" className="mt-1 text-sm text-vermilion">
                無法檢查這些日期：{bookingErrorMessage(preview.error)}
                <button type="button" onClick={() => void preview.refetch()} className={`${LINK_BUTTON} ml-2`}>
                  重試
                </button>
              </p>
            )}
            <div className="mt-1 flex gap-4">
              <button
                type="button"
                onClick={() => setShowDetail((open) => !open)}
                aria-expanded={showDetail}
                aria-controls={`${id}-detail`}
                className={LINK_BUTTON}
              >
                {showDetail ? '收起' : '明細'}
              </button>
              <button type="button" onClick={clearTargets} className={LINK_BUTTON}>
                清除
              </button>
            </div>
            {showDetail && (
              <ul id={`${id}-detail`} aria-label="已選的日期" className="mt-2 max-h-64 overflow-auto border-t border-line">
                {rows.map((row) => {
                  const status = row.items ? rowStatus(row.items) : { text: '檢查中', tone: 'text-ink-muted' }
                  const problems = row.items ? problemText(row.items, lookup) : ''
                  return (
                    <li key={row.date} className="grid grid-cols-[6.5em_1fr_auto] items-center gap-x-2 border-b border-line py-1 text-[0.9375rem]">
                      <span className="tabular-nums">{shortDate(row.date)}</span>
                      <span className={status.tone}>{status.text}</span>
                      <button
                        type="button"
                        onClick={() => removeTarget(row.date)}
                        aria-label={`移除 ${shortDate(row.date)}`}
                        className="flex size-7 items-center justify-center text-lg text-ink-muted hover:text-ink"
                      >
                        ×
                      </button>
                      {problems && <span className="col-span-2 col-start-2 text-[0.8125rem] text-ink-muted">{problems}</span>}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </div>

      {copy.isError && (
        <p role="alert" className="mt-3 text-sm text-vermilion">
          {bookingErrorMessage(copy.error)}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={submit} disabled={!canSubmit} aria-busy={copy.isPending || undefined} className="btn btn-primary btn-sm">
          {copy.isPending ? '建立中' : readyCount > 0 && allKnown ? `建立 ${readyCount} 個時段` : '建立'}
        </button>
        <button type="button" onClick={backToDay} className="btn btn-outline btn-sm">
          取消
        </button>
      </div>
    </section>
  )
}

interface CopyResultViewProps {
  host: PanelHost
  /** 來源日期 */
  date: string
  result: SlotCopyResult
  titleRef: RefObject<HTMLHeadingElement | null>
  onDone(): void
  onAgain(): void
}

function CopyResultView({ host, date, result, titleRef, onDone, onAgain }: CopyResultViewProps) {
  const titleId = useId()
  const created = result.items.filter((item) => item.status === 'CREATED')
  const skipped = result.items.filter((item) => item.status !== 'CREATED' && item.status !== 'READY')
  const conflicts = skipped.filter((item) => item.status === 'CONFLICT').length
  const reason = conflicts === skipped.length ? '時間重疊' : conflicts === 0 ? '時間已過' : '時間重疊或已過'
  const dates = [...new Set(result.items.map((item) => item.targetDate))].sort()

  return (
    <section aria-labelledby={titleId} className="flex flex-col">
      <PanelHead host={host} date={date} />
      <h2 id={titleId} ref={titleRef} tabIndex={-1} className="text-xl leading-snug font-medium focus:outline-none">
        已建立 {created.length} 個時段
      </h2>
      {skipped.length > 0 && (
        <p className="mt-1 text-ink-soft">
          略過 {skipped.length} 個（{reason}）
        </p>
      )}
      <ul aria-label="建立結果" className="mt-2 max-h-80 overflow-auto border-t border-line">
        {dates.map((date) => {
          const made = created.filter((item) => item.targetDate === date)
          const missed = skipped.filter((item) => item.targetDate === date)
          return (
            <li key={date} className="grid grid-cols-[6.5em_1fr] gap-x-2 border-b border-line py-1 text-[0.9375rem]">
              <span className="tabular-nums">{shortDate(date)}</span>
              <span className="tabular-nums">{made.length > 0 ? made.map((item) => item.startTime).join('、') : '全部略過'}</span>
              {missed.length > 0 && (
                <span className="col-start-2 text-[0.8125rem] text-ink-muted">
                  {missed
                    .map((item) => `${item.startTime}–${item.endTime} ${item.status === 'INVALID' ? '時間已過' : '重疊'}，略過`)
                    .join('；')}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={onDone} className="btn btn-primary btn-sm">
          完成
        </button>
        <button type="button" onClick={onAgain} className="btn btn-outline btn-sm">
          再複製到其他日期
        </button>
      </div>
    </section>
  )
}
