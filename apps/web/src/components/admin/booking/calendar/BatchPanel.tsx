import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useBookingServices } from '../../../../hooks/admin/booking/useBookingServices'
import {
  useBatchCreateSlots,
  useBulkDeleteSlots,
  useSlotBatchPreview,
  useSlotList,
  type SlotBatchInput,
} from '../../../../hooks/admin/booking/useSlots'
import type { AdminBookingService, AdminSlot, SlotBatchItem, SlotBatchResult } from '../../../../hooks/admin/booking/types'
import { ApiError, getErrorMessage } from '../../../../lib/api/errors'
import { addDays, dateParts, taipeiToday, toTaipeiISODate } from '../../../../lib/date'
import { focusFirstError } from '../../ui/focusFirstError'
import { bookingErrorMessage } from '../bookingErrors'
import { CapacityStepper } from './CapacityStepper'
import { formatMonthDay, formatShortDay } from './daySummary'
import { ServiceChecks } from './ServiceChecks'
import { FIELD_CLASS, TimeSelect } from './TimeSelect'
import { SEGMENT_LENGTHS, batchPlan, clockOptions, formatDuration, shiftEnd, toMin, type ClockRange } from './time'
import type { BatchPanelProps, CalendarPreview, PanelHost } from './types'

/*
 * 快速排一天：在同一天從開始到結束每隔固定長度排一段，跳過中午休息。
 * 段落由前端以 batchPlan() 算出，再交給後端預覽（dryRun）逐段檢查是否已過、是否跟現有時段或內部行程重疊；
 * 重疊的段不會送出。建立後提示訊息帶「復原」，按下時一次刪除剛建立的時段。
 */

/** 找參考時段（預設每段長度、名額、服務）時往前看的天數 */
const REFERENCE_DAYS = 60
/** 後端預覽的等待時間（毫秒），連續修改時只查最後一次 */
const PREVIEW_DELAY = 300
const CAPACITY_MAX = 99
/** 與 API 的 BatchCreateSlotsDto.items 上限相同 */
const MAX_ITEMS = 96
const TOO_MANY_MESSAGE = `一次最多 ${MAX_ITEMS} 個時段，請縮短時間或加長每段`

interface BatchValues {
  date: string
  from: string
  to: string
  /** 每段長度（分鐘） */
  length: number
  capacity: string
  rest: boolean
  restFrom: string
  restTo: string
  serviceIds: string[]
  isOpen: boolean
}

type BatchField = 'date' | 'range' | 'rest' | 'capacity' | 'serviceIds'
type BatchErrors = Partial<Record<BatchField, string>>

type CheckStatus = 'ok' | 'conflict' | 'invalid'

interface CheckedItem extends ClockRange {
  status: CheckStatus
  message: string | null
}

function isCalendarDate(value: string): boolean {
  try {
    dateParts(value)
    return true
  } catch {
    return false
  }
}

function parseCapacity(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null
  const n = Number(value)
  return n >= 1 && n <= CAPACITY_MAX ? n : null
}

/** 這天的第一個時段；這天沒有時段時用之前最近的一個 */
function referenceSlot(slots: readonly AdminSlot[], date: string): AdminSlot | undefined {
  const sameDay = slots.filter((s) => s.date === date).sort((a, b) => a.startTime.localeCompare(b.startTime))[0]
  if (sameDay) return sameDay
  return slots.filter((s) => s.date < date).sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))[0]
}

function defaultValues(date: string, services: readonly AdminBookingService[], slots: readonly AdminSlot[]): BatchValues {
  const ref = referenceSlot(slots, date)
  const refLength = ref ? toMin(ref.endTime) - toMin(ref.startTime) : 60
  const known = new Set(services.map((s) => s.id))
  const refServices = ref ? ref.services.map((s) => s.id).filter((id) => known.has(id)) : []
  return {
    date,
    from: '09:00',
    to: '17:00',
    length: (SEGMENT_LENGTHS as readonly number[]).includes(refLength) ? refLength : 60,
    capacity: String(ref ? ref.capacity : 1),
    rest: true,
    restFrom: '12:00',
    restTo: '13:00',
    serviceIds: refServices.length > 0 ? refServices : services.filter((s) => !s.specialDateOnly).map((s) => s.id),
    isOpen: true,
  }
}

/** 日期跟著日曆切換，不算未儲存的修改 */
function isDirty(values: BatchValues, initial: BatchValues): boolean {
  const strip = (v: BatchValues) => ({ ...v, date: '', serviceIds: [...v.serviceIds].sort() })
  return JSON.stringify(strip(values)) !== JSON.stringify(strip(initial))
}

function planOf(values: BatchValues): ClockRange[] {
  return batchPlan({
    from: values.from,
    to: values.to,
    length: values.length,
    rest: values.rest ? { startTime: values.restFrom, endTime: values.restTo } : null,
  })
}

const itemKey = (date: string, startTime: string, endTime: string) => `${date} ${startTime}-${endTime}`

/** 預覽結果對回目前的段落（以台北日期與起訖比對，舊的預覽結果不會套到別天）；還沒檢查到的段先當作可以建立 */
function checkPlan(plan: readonly ClockRange[], date: string, result: SlotBatchResult | undefined): CheckedItem[] {
  const byKey = new Map<string, SlotBatchItem>()
  for (const item of result?.items ?? []) {
    byKey.set(itemKey(toTaipeiISODate(new Date(item.startsAt)), item.startTime, item.endTime), item)
  }
  return plan.map((range) => {
    const found = byKey.get(itemKey(date, range.startTime, range.endTime))
    const status: CheckStatus = found?.status === 'CONFLICT' ? 'conflict' : found?.status === 'INVALID' ? 'invalid' : 'ok'
    return { ...range, status, message: found?.message ?? null }
  })
}

/** 連續修改時只取停下來後的值（第一次立即採用）；以 JSON 比對，內容相同的新物件不會重新計時 */
function useSettled<T>(value: T, delay: number): T {
  const key = JSON.stringify(value) ?? 'null'
  const [settledKey, setSettledKey] = useState(key)
  useEffect(() => {
    if (key === settledKey) return
    const timer = window.setTimeout(() => setSettledKey(key), delay)
    return () => window.clearTimeout(timer)
  }, [key, delay, settledKey])
  return useMemo(() => JSON.parse(settledKey) as T, [settledKey])
}

const API_FIELDS: Record<string, BatchField> = {
  date: 'date',
  items: 'range',
  startTime: 'range',
  endTime: 'range',
  capacity: 'capacity',
  serviceIds: 'serviceIds',
}

function mapFieldErrors(fieldErrors: Record<string, string>): BatchErrors {
  const out: BatchErrors = {}
  for (const [key, message] of Object.entries(fieldErrors)) {
    const field = API_FIELDS[key.split('.')[0]]
    if (field && !out[field]) out[field] = message
  }
  return out
}

interface EndSelectProps {
  value: string
  /** 只列晚於這個時間的選項 */
  after: string
  onChange: (value: string) => void
  id?: string
  ariaLabel?: string
  invalid?: boolean
  describedBy?: string
}

/**
 * 結束時間選單：選項只顯示時間（長度另外寫在欄位下方），窄面板也不會截斷。
 * 目前的值不在選項裡（例如早於開始）時仍列出，避免下拉顯示成別的時間。
 */
function EndSelect({ value, after, onChange, id, ariaLabel, invalid, describedBy }: EndSelectProps) {
  const options = clockOptions().filter((o) => !after || o.value > after)
  const missing = value !== '' && !options.some((o) => o.value === value)
  return (
    <select
      id={id}
      value={value}
      aria-label={ariaLabel}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy || undefined}
      onChange={(e) => onChange(e.target.value)}
      className={FIELD_CLASS}
    >
      {value === '' && <option value="">請選擇</option>}
      {missing && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.value}
        </option>
      ))}
    </select>
  )
}

/** 標頭與其他面板（SchedulePanel、SlotEditorPanel）相同：‹ 回到這天、×、標題 */
function PanelHead({ host, date, dirty }: { host: PanelHost; date: string; dirty: boolean }) {
  return (
    <div className="flex flex-col gap-1">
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
      <h2 tabIndex={-1} className="text-xl leading-snug font-medium focus:outline-none">
        快速排一天
        {dirty && <span className="ml-2.5 align-[3px] text-sm font-normal text-ink-muted">未儲存</span>}
      </h2>
    </div>
  )
}

/** 「快速排一天」面板：載入服務與參考時段後顯示表單 */
export function BatchPanel({ host, state }: BatchPanelProps) {
  const [openedOn] = useState(state.date)
  const validOpenedOn = isCalendarDate(openedOn)
  const services = useBookingServices()
  const history = useSlotList(
    { from: validOpenedOn ? addDays(openedOn, -REFERENCE_DAYS) : openedOn, to: openedOn },
    { enabled: validOpenedOn },
  )

  const leave = useEffectEvent(() => {
    host.setPreview(null)
    host.setDirty(false)
  })
  useEffect(() => () => leave(), [])

  const headDate = isCalendarDate(state.date) ? state.date : taipeiToday()

  // 已有服務資料時不換成錯誤畫面：背景重新取得失敗不能把填到一半的表單換掉
  if (!services.data && services.isError) {
    return (
      <div className="flex flex-col gap-4">
        <PanelHead host={host} date={headDate} dirty={false} />
        <p role="alert" className="text-vermilion">
          {getErrorMessage(services.error)}
        </p>
        <div>
          <button type="button" onClick={() => void services.refetch()} className="btn btn-outline btn-sm">
            重新載入
          </button>
        </div>
      </div>
    )
  }

  if (!services.data || (history.isPending && history.fetchStatus !== 'idle')) {
    return (
      <div className="flex flex-col gap-4">
        <PanelHead host={host} date={headDate} dirty={false} />
        <p role="status" className="text-ink-muted">
          載入中
        </p>
      </div>
    )
  }

  return (
    <BatchForm
      host={host}
      state={state}
      services={services.data}
      initial={defaultValues(validOpenedOn ? openedOn : headDate, services.data, history.data ?? [])}
    />
  )
}

interface BatchFormProps extends BatchPanelProps {
  services: AdminBookingService[]
  initial: BatchValues
}

function BatchForm({ host, state, services, initial: initialFromProps }: BatchFormProps) {
  const id = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const [initial] = useState(initialFromProps)
  const [values, setValues] = useState(initialFromProps)
  const [errors, setErrors] = useState<BatchErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const today = taipeiToday()
  const batch = useBatchCreateSlots()
  const bulkDelete = useBulkDeleteSlots()

  // 使用者在日曆上點了別天：只換日期，其他設定保留
  const [syncedDate, setSyncedDate] = useState(state.date)
  if (state.date !== syncedDate) {
    setSyncedDate(state.date)
    if (isCalendarDate(state.date)) {
      setValues((v) => ({ ...v, date: state.date }))
      setErrors((e) => ({ ...e, date: undefined, range: undefined }))
    }
  }

  const dateValid = isCalendarDate(values.date)
  const panelDate = dateValid ? values.date : initial.date
  const dirty = isDirty(values, initial)
  const plan = useMemo(() => planOf(values), [values])
  const capacity = parseCapacity(values.capacity)
  const rangeValid = Boolean(values.from && values.to && values.to > values.from)
  const tooMany = plan.length > MAX_ITEMS

  const previewInput: SlotBatchInput | null =
    dateValid && plan.length > 0 && !tooMany && values.serviceIds.length > 0 && capacity !== null
      ? { date: values.date, items: plan, capacity, isOpen: values.isOpen, serviceIds: values.serviceIds }
      : null
  const settledInput = useSettled(previewInput, PREVIEW_DELAY)
  const check = useSlotBatchPreview(settledInput)
  const checked = useMemo(() => checkPlan(plan, values.date, check.data), [plan, values.date, check.data])
  const okItems = checked.filter((i) => i.status === 'ok')
  const conflictItems = checked.filter((i) => i.status === 'conflict')
  const invalidGroups = new Map<string, string[]>()
  for (const item of checked) {
    if (item.status !== 'invalid') continue
    const message = item.message ?? '不能建立'
    invalidGroups.set(message, [...(invalidGroups.get(message) ?? []), item.startTime])
  }

  const preview: CalendarPreview | null = dateValid
    ? {
        kind: 'batch',
        date: values.date,
        items: checked.map((i) => ({ startTime: i.startTime, endTime: i.endTime, ok: i.status === 'ok' })),
      }
    : null
  const previewKey = JSON.stringify(preview)

  const report = useEffectEvent((nextDirty: boolean, nextPreview: CalendarPreview | null) => {
    host.setDirty(nextDirty)
    host.setPreview(nextPreview)
  })
  useEffect(() => {
    report(dirty, JSON.parse(previewKey) as CalendarPreview | null)
  }, [dirty, previewKey])

  function update<K extends keyof BatchValues>(key: K, value: BatchValues[K], clear: BatchField[] = []) {
    setValues((v) => ({ ...v, [key]: value }))
    if (clear.length > 0) setErrors((e) => ({ ...e, ...Object.fromEntries(clear.map((f) => [f, undefined])) }))
    setFormError(null)
  }

  /** 休息開始改變時，休息結束跟著移動，保持原本長度 */
  function changeRestFrom(next: string) {
    setValues((v) => {
      const shifted = shiftEnd({ startTime: v.restFrom, endTime: v.restTo }, next)
      return { ...v, restFrom: next, restTo: shifted || (v.restTo > next ? v.restTo : '') }
    })
    setErrors((e) => ({ ...e, rest: undefined, range: undefined }))
    setFormError(null)
  }

  function validate(): BatchErrors {
    const out: BatchErrors = {}
    if (!dateValid) out.date = '請選擇日期'
    else if (values.date < today) out.date = '請選擇今天以後的日期'
    if (!rangeValid) out.range = '結束要晚於開始'
    else if (tooMany) out.range = TOO_MANY_MESSAGE
    if (values.rest && (!values.restFrom || !values.restTo || values.restTo <= values.restFrom)) {
      out.rest = '休息結束要晚於休息開始'
    }
    if (capacity === null) out.capacity = `名額請填 1～${CAPACITY_MAX}`
    if (values.serviceIds.length === 0) out.serviceIds = '請至少勾選一項服務'
    if (!out.date && !out.range && !out.rest && okItems.length === 0) out.range = '沒有可以建立的時段'
    return out
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (batch.isPending) return
    const next = validate()
    setErrors(next)
    setFormError(null)
    if (Object.values(next).some(Boolean) || capacity === null) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    const date = values.date
    batch.mutate(
      {
        date,
        items: okItems.map(({ startTime, endTime }) => ({ startTime, endTime })),
        capacity,
        isOpen: values.isOpen,
        serviceIds: values.serviceIds,
      },
      {
        onSuccess: (result) => {
          const created = result.items.flatMap((i) => (i.status === 'CREATED' && i.createdSlotId ? [i.createdSlotId] : []))
          if (created.length === 0) {
            setFormError('沒有建立任何時段，時間跟現有時段或內部行程重疊')
            void check.refetch()
            return
          }
          const skipped = result.items.length - created.length
          host.setDirty(false)
          host.notify(`已建立 ${formatShortDay(date)} ${created.length} 個時段${skipped > 0 ? `，${skipped} 段未建立` : ''}`, {
            undo: async () => {
              const removed = await bulkDelete.mutateAsync(created)
              const inUse = removed.skipped.filter((s) => s.reason === 'IN_USE').length
              const gone = removed.skipped.length - inUse
              const reasons = [inUse > 0 && `${inUse} 個時段已有預約紀錄，沒有刪除`, gone > 0 && `${gone} 個時段已不存在`].filter(Boolean)
              // ApiError：提示訊息才會顯示這段說明（一般 Error 只會顯示「未預期的錯誤」）
              if (reasons.length > 0) throw new ApiError({ status: 409, code: 'SLOT_IN_USE', message: reasons.join('；') })
            },
          })
          host.open({ mode: 'day', date })
        },
        onError: (error) => {
          const fieldErrors = error instanceof ApiError ? mapFieldErrors(error.fieldErrors) : {}
          if (Object.keys(fieldErrors).length > 0) {
            setErrors(fieldErrors)
            requestAnimationFrame(() => focusFirstError(formRef.current))
          } else {
            setFormError(bookingErrorMessage(error))
          }
        },
      },
    )
  }

  const errorId = (field: BatchField) => `${id}-${field}-error`
  const describedBy = (field: BatchField) => (errors[field] ? errorId(field) : undefined)
  const errorText = (field: BatchField) =>
    errors[field] ? (
      <p id={errorId(field)} className="mt-1 text-[0.9375rem] text-vermilion">
        {errors[field]}
      </p>
    ) : null

  let summary: ReactNode
  if (!rangeValid) summary = <p className="text-ink-muted">結束要晚於開始</p>
  else if (plan.length === 0) summary = <p className="text-ink-muted">排不下一段</p>
  else if (tooMany) summary = <p className="text-vermilion">{TOO_MANY_MESSAGE}</p>
  else {
    summary = (
      <>
        <p>{okItems.length > 0 ? `共 ${okItems.length} 段：${okItems.map((i) => i.startTime).join('、')}` : '沒有可以建立的時段'}</p>
        {conflictItems.length > 0 && (
          <p className="text-ink-muted">{conflictItems.map((i) => i.startTime).join('、')} 跟現有時段或內部行程重疊，不會建立</p>
        )}
        {[...invalidGroups].map(([message, starts]) => (
          <p key={message} className="text-ink-muted">
            {starts.join('、')}：{message}
          </p>
        ))}
        {check.isError && <p className="text-ink-muted">無法檢查是否重疊：{getErrorMessage(check.error)}</p>}
      </>
    )
  }

  const label = 'mb-1 block font-medium'
  const spanHintId = `${id}-span`
  const spanMinutes = rangeValid ? toMin(values.to) - toMin(values.from) : 0

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      <PanelHead host={host} date={panelDate} dirty={dirty} />
      <form ref={formRef} onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-5">
        <div>
          <label htmlFor={`${id}-date`} className={label}>
            日期
          </label>
          <input
            id={`${id}-date`}
            type="date"
            value={values.date}
            min={today}
            onChange={(e) => update('date', e.target.value, ['date', 'range'])}
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={describedBy('date')}
            className={FIELD_CLASS}
          />
          {errorText('date')}
        </div>

        <div>
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor={`${id}-from`} className={label}>
                開始
              </label>
              <TimeSelect id={`${id}-from`} value={values.from} onChange={(v) => update('from', v, ['range'])} />
            </div>
            <div className="min-w-0">
              <label htmlFor={`${id}-to`} className={label}>
                結束
              </label>
              <EndSelect
                id={`${id}-to`}
                value={values.to}
                after={values.from}
                invalid={Boolean(errors.range)}
                describedBy={[spanMinutes > 0 ? spanHintId : '', describedBy('range') ?? ''].filter(Boolean).join(' ')}
                onChange={(v) => update('to', v, ['range'])}
              />
            </div>
          </div>
          {spanMinutes > 0 && (
            <p id={spanHintId} className="mt-1 text-sm text-ink-muted">
              共 {formatDuration(spanMinutes)}
            </p>
          )}
          {errorText('range')}
        </div>

        <div className="grid grid-cols-1 gap-3 @xs:grid-cols-2">
          <div>
            <label htmlFor={`${id}-length`} className={label}>
              每段長度
            </label>
            <select
              id={`${id}-length`}
              value={values.length}
              onChange={(e) => update('length', Number(e.target.value), ['range'])}
              className={FIELD_CLASS}
            >
              {SEGMENT_LENGTHS.map((m) => (
                <option key={m} value={m}>
                  {formatDuration(m)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-capacity`} className={label}>
              每段名額
            </label>
            <CapacityStepper
              id={`${id}-capacity`}
              value={values.capacity}
              max={CAPACITY_MAX}
              invalid={Boolean(errors.capacity)}
              describedBy={describedBy('capacity')}
              onChange={(v) => update('capacity', v, ['capacity'])}
            />
            {errorText('capacity')}
          </div>
        </div>

        <div>
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={values.rest}
              onChange={(e) => update('rest', e.target.checked, ['rest', 'range'])}
              className="size-[1.125rem] accent-vermilion"
            />
            中午休息
          </label>
          {values.rest && (
            <div className="mt-1.5 grid grid-cols-2 gap-3">
              <TimeSelect ariaLabel="休息開始" value={values.restFrom} onChange={changeRestFrom} />
              <EndSelect
                ariaLabel="休息結束"
                value={values.restTo}
                after={values.restFrom}
                invalid={Boolean(errors.rest)}
                describedBy={describedBy('rest')}
                onChange={(v) => update('restTo', v, ['rest', 'range'])}
              />
            </div>
          )}
          {errorText('rest')}
        </div>

        <ServiceChecks
          services={services}
          value={values.serviceIds}
          error={errors.serviceIds}
          onChange={(ids) => update('serviceIds', ids, ['serviceIds'])}
        />

        <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 self-start">
          <input
            type="checkbox"
            checked={values.isOpen}
            onChange={(e) => update('isOpen', e.target.checked)}
            className="size-[1.125rem] accent-vermilion"
          />
          開放預約
        </label>

        <div aria-live="polite" className="flex flex-col gap-1 border-t border-line pt-4 text-[0.9375rem]">
          {summary}
        </div>

        {formError && (
          <p role="alert" className="text-vermilion">
            {formError}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={okItems.length === 0 || tooMany || batch.isPending}
            aria-busy={batch.isPending || undefined}
            className="btn btn-primary btn-sm"
          >
            {batch.isPending ? '建立中' : okItems.length > 0 && !tooMany ? `建立 ${okItems.length} 個時段` : '建立時段'}
          </button>
          <button type="button" onClick={() => host.open({ mode: 'day', date: panelDate })} className="btn btn-outline btn-sm">
            取消
          </button>
        </div>
      </form>
    </div>
  )
}
