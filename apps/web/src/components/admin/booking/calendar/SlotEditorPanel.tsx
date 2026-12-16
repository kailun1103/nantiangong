import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../../../lib/api/errors'
import { taipeiToday } from '../../../../lib/date'
import { useBookingServices } from '../../../../hooks/admin/booking/useBookingServices'
import { useInternalScheduleList } from '../../../../hooks/admin/booking/useInternalSchedules'
import { useBulkDeleteSlots, useCreateSlot, useDeleteSlot, usePatchSlot, useSlot, useSlotList } from '../../../../hooks/admin/booking/useSlots'
import type { AdminBookingService, AdminSlotDetail, InternalSchedule } from '../../../../hooks/admin/booking/types'
import ConfirmDialog from '../../ui/ConfirmDialog'
import { focusFirstError, focusFirstErrorSoon } from '../../ui/focusFirstError'
import { AppointmentStatusBadge } from '../AppointmentBits'
import { bookingErrorMessage, isStaleError } from '../bookingErrors'
import {
  affectedByRemoval,
  mapSlotFieldErrors,
  slotToForm,
  toCreateSlotInput,
  toUpdateSlotInput,
  validateSlotForm,
  type SlotFormErrors,
  type SlotFormValues,
} from '../slotFormModel'
import { isValidTime } from '../slotUtils'
import { CapacityStepper } from './CapacityStepper'
import { formatMonthDay, formatShortDay } from './daySummary'
import { ServiceChecks, type ServiceOption } from './ServiceChecks'
import { FIELD_CLASS, TimeSelect } from './TimeSelect'
import { formatDuration, nextGap, overlaps, shiftEnd, suggestTimes, toMin, type ClockRange } from './time'
import type { CalendarPreview, PanelHost, SlotEditorPanelProps } from './types'

/*
 * 右側面板：新增或編輯一個時段。
 * - 新增：日期／時間跟著工作區（使用者點日曆）改變，其他欄位保留；服務與名額沿用當天最近的時段。
 * - 即時檢查與當天其他時段、內部行程是否重疊，提供「改成 HH:MM–HH:MM」一鍵改到空檔。
 * - 儲存、刪除後回到這天的時段清單，提示訊息附「復原」。
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const LABEL = 'mb-1 block text-[0.9375rem] font-medium'
const ERROR = 'mt-1 text-[0.9375rem] text-vermilion'
const HELP = 'mt-1 text-sm text-ink-muted'

/** 整天的內部行程視為 00:00–24:00 */
function scheduleRange(schedule: InternalSchedule): ClockRange {
  return schedule.allDay || !schedule.startTime || !schedule.endTime
    ? { startTime: '00:00', endTime: '24:00' }
    : { startTime: schedule.startTime, endTime: schedule.endTime }
}

function scheduleLabel(schedule: InternalSchedule): string {
  return `${schedule.title} ${schedule.allDay || !schedule.startTime ? '整天' : `${schedule.startTime}–${schedule.endTime}`}`
}

const rangeText = (r: ClockRange) => `${r.startTime}–${r.endTime}`

function sameForm(a: SlotFormValues, b: SlotFormValues): boolean {
  const sorted = (ids: string[]) => [...ids].sort().join(',')
  return (
    a.date === b.date &&
    a.start === b.start &&
    a.end === b.end &&
    a.capacity.trim() === b.capacity.trim() &&
    a.isOpen === b.isOpen &&
    a.note.trim() === b.note.trim() &&
    sorted(a.serviceIds) === sorted(b.serviceIds)
  )
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.code === 'NOT_FOUND')
}

/** 回報未儲存狀態與日曆預覽；只在內容改變時呼叫，host 每次 render 換新物件也不會重複呼叫 */
function useHostReport(host: PanelHost, dirty: boolean, preview: CalendarPreview | null) {
  const hostRef = useRef(host)
  useLayoutEffect(() => {
    hostRef.current = host
  })
  useEffect(() => {
    hostRef.current.setDirty(dirty)
  }, [dirty])
  const previewKey = JSON.stringify(preview)
  useEffect(() => {
    hostRef.current.setPreview(JSON.parse(previewKey) as CalendarPreview | null)
  }, [previewKey])
  // 表單被換掉（例如時段被別人刪除而顯示「找不到」）時不再留著未儲存與預覽
  useEffect(
    () => () => {
      hostRef.current.setDirty(false)
      hostRef.current.setPreview(null)
    },
    [],
  )
}

interface HeadProps {
  host: PanelHost
  date: string
  title: string
  dirty?: boolean
}

function PanelHead({ host, date, title, dirty = false }: HeadProps) {
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true })
  }, [])
  return (
    <>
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
      <h2 ref={titleRef} tabIndex={-1} className="text-xl leading-snug font-medium focus:outline-none">
        {title}
        {dirty && <span className="ml-2.5 align-[3px] text-sm font-normal text-ink-muted">未儲存</span>}
      </h2>
    </>
  )
}

function PanelMessage({ host, date, title, children }: { host: PanelHost; date: string; title: string; children: ReactNode }) {
  return (
    <div>
      <PanelHead host={host} date={date} title={title} />
      <div className="mt-2 text-ink-soft">{children}</div>
    </div>
  )
}

export function SlotEditorPanel({ host, state }: SlotEditorPanelProps) {
  if (state.mode === 'slot') return <ExistingSlot key={state.slotId} host={host} slotId={state.slotId} date={state.date} />
  return <NewSlot host={host} state={state} />
}

function NewSlot({ host, state }: { host: PanelHost; state: Extract<SlotEditorPanelProps['state'], { mode: 'new' }> }) {
  const services = useBookingServices()
  // 已有服務資料時一律顯示表單：背景重新取得失敗不能把填到一半的表單換掉
  if (services.data) return <SlotEditor host={host} panelDate={state.date} services={services.data} newState={state} />
  if (services.isPending)
    return (
      <PanelMessage host={host} date={state.date} title="新增時段">
        <p role="status">載入中</p>
      </PanelMessage>
    )
  return (
    <PanelMessage host={host} date={state.date} title="新增時段">
      <p role="alert">{bookingErrorMessage(services.error)}</p>
      <button type="button" onClick={() => void services.refetch()} className="btn btn-outline btn-sm mt-2">
        重試
      </button>
    </PanelMessage>
  )
}

function ExistingSlot({ host, slotId, date }: { host: PanelHost; slotId: string; date: string }) {
  // 刪除中：不再取得這個時段（刪除成功後重新取得會變成「找不到」）
  const [deleting, setDeleting] = useState(false)
  const query = useSlot(slotId, { enabled: !deleting })
  const services = useBookingServices()
  const [shown, setShown] = useState<AdminSlotDetail | undefined>(query.data)
  const [reload, setReload] = useState(0)
  if (query.data && query.data !== shown) setShown(query.data)

  if (!deleting && query.isError && isNotFound(query.error))
    return (
      <PanelMessage host={host} date={date} title="找不到這個時段">
        <p>可能已被刪除。</p>
      </PanelMessage>
    )
  // 服務只在還沒有資料時才顯示載入或錯誤；背景重新取得失敗時表單保留
  if (!shown || !services.data) {
    if (query.isError || services.isError)
      return (
        <PanelMessage host={host} date={date} title="時段">
          <p role="alert">{bookingErrorMessage(query.error ?? services.error)}</p>
          <button
            type="button"
            onClick={() => {
              if (query.isError) void query.refetch()
              if (services.isError) void services.refetch()
            }}
            className="btn btn-outline btn-sm mt-2"
          >
            重試
          </button>
        </PanelMessage>
      )
    return (
      <PanelMessage host={host} date={date} title="時段">
        <p role="status">載入中</p>
      </PanelMessage>
    )
  }
  return (
    <SlotEditor
      key={reload}
      host={host}
      panelDate={date}
      slot={shown}
      services={services.data}
      onDeleting={setDeleting}
      onReload={async () => {
        const fresh = await query.refetch()
        if (fresh.data) setShown(fresh.data)
        setReload((n) => n + 1)
      }}
    />
  )
}

interface EditorProps {
  host: PanelHost
  /** 面板所屬日期（返回這天的清單） */
  panelDate: string
  services: AdminBookingService[]
  /** 編輯時的時段（最新資料） */
  slot?: AdminSlotDetail
  /** 新增時工作區傳來的日期與時間 */
  newState?: { date: string; startTime?: string; endTime?: string }
  onDeleting?: (deleting: boolean) => void
  /** 版本衝突後重新載入最新資料（重建表單） */
  onReload?: () => Promise<void>
}

function initialValues(slot: AdminSlotDetail | undefined, newState: EditorProps['newState']): SlotFormValues {
  if (slot) return slotToForm(slot)
  return {
    date: newState?.date ?? '',
    start: newState?.startTime ?? '09:00',
    end: newState?.endTime ?? '10:00',
    serviceIds: [],
    capacity: '1',
    isOpen: true,
    note: '',
  }
}

function SlotEditor({ host, panelDate, services, slot, newState, onDeleting, onReload }: EditorProps) {
  const id = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const today = taipeiToday()
  const isNew = !slot
  // 送出時比對與帶版本用的原始資料（表單建立時的時段）
  const [original] = useState(slot)
  const [base, setBase] = useState(() => initialValues(slot, newState))
  const [values, setValues] = useState(base)
  const [errors, setErrors] = useState<SlotFormErrors>({})
  const [message, setMessage] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [touched, setTouched] = useState({ times: Boolean(newState?.startTime), services: false, capacity: false })
  const [prefilled, setPrefilled] = useState(!isNew)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // 伺服器回的時間衝突（SLOT_OVERLAP／SLOT_BLOCKED）：畫面上的清單還不知道時才會出現；改時間就清掉
  const [serverConflict, setServerConflict] = useState<string | null>(null)

  const create = useCreateSlot()
  const patch = usePatchSlot()
  const remove = useDeleteSlot()
  const undoCreate = useBulkDeleteSlots()
  const undoPatch = usePatchSlot()
  const undoDelete = useCreateSlot()

  // 新增時：使用者點日曆換日期或時間，只同步這幾個欄位
  const stateKey = newState ? `${newState.date}|${newState.startTime ?? ''}|${newState.endTime ?? ''}` : ''
  const [seenKey, setSeenKey] = useState(stateKey)
  if (newState && seenKey !== stateKey) {
    setSeenKey(stateKey)
    setValues((v) => ({ ...v, date: newState.date, start: newState.startTime ?? v.start, end: newState.endTime ?? v.end }))
    if (newState.startTime) setTouched((t) => ({ ...t, times: true }))
    setErrors((e) => ({ ...e, date: undefined, start: undefined, end: undefined }))
    setServerConflict(null)
    setMessage(null)
  }

  const locked = Boolean(slot?.timeLocked)
  const validDate = ISO_DATE.test(values.date)
  const dayQuery = useSlotList({ from: values.date, to: values.date }, { enabled: validDate })
  const scheduleQuery = useInternalScheduleList({ from: values.date, to: values.date }, { enabled: validDate })
  const daySlots = validDate
    ? (dayQuery.data ?? []).filter((s) => s.date === values.date && s.id !== slot?.id).sort((a, b) => a.startTime.localeCompare(b.startTime))
    : []
  const daySchedules = validDate ? (scheduleQuery.data ?? []).filter((s) => s.date === values.date) : []

  // 新增：當天時段載入後，沿用最近一段的服務與名額（使用者還沒改過的欄位才帶入）
  const dayReady = !validDate || dayQuery.isError || (dayQuery.isSuccess && !dayQuery.isPlaceholderData)
  if (!prefilled && dayReady) {
    setPrefilled(true)
    // 只帶入使用者還沒動過的欄位；同時更新比對基準，帶入的值不算「未儲存」
    const filled: Partial<SlotFormValues> = {}
    if (!touched.times) {
      const last = daySlots.at(-1)
      const suggested = suggestTimes(daySlots, last ? last.endTime : '09:00')
      filled.start = suggested.startTime
      filled.end = suggested.endTime
    }
    const start = filled.start ?? values.start
    const ref = daySlots.filter((s) => s.endTime <= start).at(-1) ?? daySlots[0]
    if (!touched.services) {
      filled.serviceIds = ref
        ? ref.services.map((s) => s.id)
        : services.filter((s) => !s.specialDateOnly && s.bookingEnabled).map((s) => s.id)
    }
    if (!touched.capacity && ref) filled.capacity = String(ref.capacity)
    setValues((v) => ({ ...v, ...filled }))
    setBase((b) => ({ ...b, ...filled }))
  }

  const dirty = !sameForm(values, base)
  const range = { startTime: values.start, endTime: values.end }
  const timesValid = isValidTime(values.start) && isValidTime(values.end) && values.end > values.start
  const timeChanged =
    !original || values.date !== original.date || values.start !== original.startTime || values.end !== original.endTime
  // 時間沒改的時段不檢查（只改名額、服務等仍可儲存）
  const overlapping = timesValid && !locked && timeChanged ? daySlots.filter((s) => overlaps(range, s)) : []
  const scheduleHits = timesValid ? daySchedules.filter((s) => overlaps(range, scheduleRange(s))) : []
  const blocked = timeChanged && !locked && scheduleHits.length > 0
  // 已知會被擋下的時間：訊息只出現一次（在送出按鈕上方），按鈕停用
  const conflicted = Boolean(serverConflict) || overlapping.length > 0 || blocked
  const gap =
    overlapping.length > 0 || blocked
      ? nextGap([...daySlots, ...daySchedules.map(scheduleRange)], values.start, toMin(values.end) - toMin(values.start))
      : null
  const affected = affectedByRemoval(slot, values.serviceIds)
  const minCapacity = slot ? Math.max(1, slot.activeCount) : 1
  const pending = create.isPending || patch.isPending

  const preview: CalendarPreview | null =
    validDate && timesValid
      ? { kind: 'slot', date: values.date, startTime: values.start, endTime: values.end, ...(slot ? { slotId: slot.id } : {}) }
      : null
  useHostReport(host, dirty, preview)

  const serviceOptions: ServiceOption[] = [
    ...services,
    ...(slot?.services ?? []).filter((s) => !services.some((known) => known.id === s.id)).map((s) => ({ id: s.id, name: s.name })),
  ]

  function update<K extends keyof SlotFormValues>(key: K, value: SlotFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }))
    setMessage(null)
    if (key === 'date' || key === 'start' || key === 'end') {
      setTouched((t) => ({ ...t, times: true }))
      setErrors((e) => ({ ...e, date: undefined, start: undefined, end: undefined }))
      setServerConflict(null)
    } else {
      if (key === 'serviceIds') setTouched((t) => ({ ...t, services: true }))
      if (key === 'capacity') setTouched((t) => ({ ...t, capacity: true }))
      if (key !== 'isOpen') setErrors((e) => ({ ...e, [key]: undefined }))
    }
  }

  function changeStart(start: string) {
    const prev = { startTime: values.start, endTime: values.end }
    update('start', start)
    setValues((v) => ({ ...v, end: shiftEnd(prev, start) || (prev.endTime > start ? prev.endTime : '') }))
  }

  function applyGap(next: ClockRange) {
    setValues((v) => ({ ...v, start: next.startTime, end: next.endTime }))
    setTouched((t) => ({ ...t, times: true }))
    setErrors((e) => ({ ...e, start: undefined, end: undefined }))
    setServerConflict(null)
    document.getElementById(`${id}-start`)?.focus({ preventScroll: true })
  }

  function validate(): SlotFormErrors {
    const next = validateSlotForm(values, { minCapacity: slot ? minCapacity : undefined, slot })
    if (!next.date && isNew && values.date < today) next.date = '請選擇今天以後的日期'
    return next
  }

  function handleError(error: unknown) {
    if (isStaleError(error)) {
      setStale(true)
      return
    }
    if (error instanceof ApiError) {
      if (error.code === 'SLOT_OVERLAP' || error.code === 'SLOT_BLOCKED') {
        setServerConflict(error.fieldErrors.startTime || error.message)
        focusFirstErrorSoon(() => formRef.current)
        return
      }
      const mapped = mapSlotFieldErrors(error.fieldErrors)
      if (Object.values(mapped).some(Boolean)) {
        setErrors(mapped)
        focusFirstErrorSoon(() => formRef.current)
        return
      }
    }
    setMessage(bookingErrorMessage(error))
  }

  function finish(date: string) {
    host.setDirty(false)
    host.open({ mode: 'day', date })
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (pending || conflicted) return
    const next = validate()
    setErrors(next)
    setMessage(null)
    if (Object.values(next).some(Boolean)) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    if (!original) {
      create.mutate(toCreateSlotInput(values), {
        onSuccess: (created) => {
          host.notify(`已新增 ${formatShortDay(created.date)} ${created.startTime}–${created.endTime}`, {
            undo: async () => {
              const result = await undoCreate.mutateAsync([created.id])
              // ApiError：提示訊息才會顯示這段說明（一般 Error 只會顯示「未預期的錯誤」）
              if (result.skipped.length > 0) throw new ApiError({ status: 409, code: 'SLOT_IN_USE', message: result.skipped[0].message })
            },
          })
          finish(created.date)
        },
        onError: handleError,
      })
      return
    }
    if (!dirty) {
      finish(original.date)
      return
    }
    patch.mutate(
      { id: original.id, payload: toUpdateSlotInput(original, values) },
      {
        onSuccess: (updated) => {
          const kept = original.isOpen && !updated.isOpen && updated.activeCount > 0 ? `（已關閉，${updated.activeCount} 筆預約保留）` : ''
          host.notify(`已儲存 ${formatShortDay(updated.date)} ${updated.startTime}–${updated.endTime}${kept}`, {
            // 復原用這次儲存後的版本，把改過的欄位改回原本的值
            undo: async () => {
              await undoPatch.mutateAsync({ id: updated.id, payload: toUpdateSlotInput(updated, slotToForm(original)) })
            },
          })
          finish(updated.date)
        },
        onError: handleError,
      },
    )
  }

  function doDelete() {
    if (!slot || remove.isPending) return
    const target = slot
    setDeleteError(null)
    onDeleting?.(true)
    remove.mutate(
      { id: target.id, expectedVersion: target.version },
      {
        onSuccess: () => {
          setConfirmDelete(false)
          host.notify(`已刪除 ${formatShortDay(target.date)} ${target.startTime}–${target.endTime}`, {
            undo: async () => {
              await undoDelete.mutateAsync(toCreateSlotInput(slotToForm(target)))
            },
          })
          finish(target.date)
        },
        onError: (error) => {
          onDeleting?.(false)
          if (isStaleError(error)) {
            setConfirmDelete(false)
            setStale(true)
            return
          }
          setDeleteError(bookingErrorMessage(error))
        },
      },
    )
  }

  const err = (key: keyof SlotFormErrors) => (errors[key] ? `${id}-${key}-error` : undefined)
  const describe = (...ids: Array<string | undefined | false>) => ids.filter(Boolean).join(' ') || undefined
  const lockId = `${id}-lock`
  const conflictId = `${id}-conflict`
  const capHintId = `${id}-cap-hint`

  return (
    <div>
      <PanelHead host={host} date={panelDate} title={slot ? `${slot.startTime}–${slot.endTime}` : '新增時段'} dirty={dirty} />
      {slot && (
        <p className="mb-1 text-[0.9375rem] text-ink-soft">
          已預約 {slot.activeCount} 人，名額 {slot.capacity}
        </p>
      )}

      <form ref={formRef} onSubmit={submit} noValidate className="mt-3 flex flex-col gap-4">
        <div>
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label htmlFor={`${id}-date`} className={LABEL}>
                日期
              </label>
              <input
                id={`${id}-date`}
                type="date"
                value={values.date}
                min={isNew ? today : undefined}
                disabled={locked}
                onChange={(e) => update('date', e.target.value)}
                aria-invalid={errors.date ? true : undefined}
                aria-describedby={describe(err('date'), locked && lockId)}
                className={FIELD_CLASS}
              />
            </div>
            <div>
              <label htmlFor={`${id}-start`} className={LABEL}>
                開始
              </label>
              <TimeSelect
                id={`${id}-start`}
                value={values.start}
                onChange={changeStart}
                disabled={locked}
                invalid={Boolean(errors.start) || conflicted}
                describedBy={describe(err('start'), conflicted && conflictId, locked && lockId)}
              />
            </div>
            <div>
              <label htmlFor={`${id}-end`} className={LABEL}>
                結束
              </label>
              <TimeSelect
                id={`${id}-end`}
                value={values.end}
                after={values.start}
                onChange={(end) => update('end', end)}
                disabled={locked}
                invalid={Boolean(errors.end)}
                describedBy={describe(err('end'), locked && lockId)}
              />
            </div>
          </div>
          {(['date', 'start', 'end'] as const).map(
            (key) =>
              errors[key] && (
                <p key={key} id={`${id}-${key}-error`} className={ERROR}>
                  {errors[key]}
                </p>
              ),
          )}
          {timesValid && <p className={HELP}>共 {formatDuration(toMin(values.end) - toMin(values.start))}</p>}
          {locked && (
            <p id={lockId} className={HELP}>
              已有預約紀錄，日期和時間不能改。
            </p>
          )}
          {!blocked &&
            scheduleHits.map((h) => (
              <p key={h.id} className={HELP}>
                同時間有內部行程：{scheduleLabel(h)}
              </p>
            ))}
        </div>

        <div>
          <ServiceChecks services={serviceOptions} value={values.serviceIds} onChange={(ids) => update('serviceIds', ids)} error={errors.serviceIds} />
          {affected.length > 0 && (
            <div className="mt-1.5 text-sm text-vermilion-deep">
              <p>這些預約用到取消勾選的服務，請先改期或取消：</p>
              <ul>
                {affected.map((a) => (
                  <li key={a.id}>
                    <Link to={`/admin/appointments/${a.id}`} className="text-link">
                      {a.reference}
                    </Link>{' '}
                    {a.participantName}（{a.serviceName}）
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
          <div>
            <label htmlFor={`${id}-capacity`} className={LABEL}>
              名額
            </label>
            <CapacityStepper
              id={`${id}-capacity`}
              value={values.capacity}
              min={minCapacity}
              onChange={(capacity) => update('capacity', capacity)}
              invalid={Boolean(errors.capacity)}
              describedBy={describe(err('capacity'), Boolean(slot?.activeCount) && capHintId)}
            />
            {slot && slot.activeCount > 0 && (
              <p id={capHintId} className={HELP}>
                不能少於已預約的 {slot.activeCount} 人
              </p>
            )}
            {errors.capacity && (
              <p id={`${id}-capacity-error`} className={ERROR}>
                {errors.capacity}
              </p>
            )}
          </div>
          <div>
            <span className={LABEL}>狀態</span>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={values.isOpen}
                onChange={(e) => update('isOpen', e.target.checked)}
                className="size-[1.125rem] accent-vermilion"
              />
              開放預約
            </label>
          </div>
        </div>

        <div>
          <label htmlFor={`${id}-note`} className={LABEL}>
            內部說明
          </label>
          <textarea
            id={`${id}-note`}
            rows={2}
            value={values.note}
            placeholder="只有後台看得到"
            onChange={(e) => update('note', e.target.value)}
            aria-invalid={errors.note ? true : undefined}
            aria-describedby={err('note')}
            className={`${FIELD_CLASS} h-auto resize-y py-2`}
          />
          {errors.note && (
            <p id={`${id}-note-error`} className={ERROR}>
              {errors.note}
            </p>
          )}
        </div>

        {slot && (
          <section aria-labelledby={`${id}-bookings`}>
            <h3 id={`${id}-bookings`} className="text-[0.9375rem] font-medium">
              預約名單
            </h3>
            {slot.activeAppointments.length > 0 ? (
              <ul className="mt-1.5 border-t border-line">
                {slot.activeAppointments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line py-1.5 text-[0.9375rem]">
                    <Link to={`/admin/appointments/${a.id}`} className="text-link tabular-nums">
                      {a.reference}
                    </Link>
                    <span>{a.participantName}</span>
                    <span className="text-ink-muted">{a.serviceName}</span>
                    <span className="ml-auto">
                      <AppointmentStatusBadge status={a.status} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={HELP}>沒有預約</p>
            )}
          </section>
        )}

        {stale && (
          <div role="alert" className="text-[0.9375rem] text-vermilion">
            <p>這個時段剛被其他人更新，修改還沒儲存。</p>
            {onReload && (
              <button
                type="button"
                onClick={() => {
                  setStale(false)
                  void onReload()
                }}
                className="btn btn-outline btn-sm mt-1.5"
              >
                載入最新資料
              </button>
            )}
          </div>
        )}
        {message && (
          <p role="alert" className="text-[0.9375rem] text-vermilion">
            {message}
          </p>
        )}

        <div className="sticky bottom-0 z-[2] border-t border-line bg-white pt-3 pb-1.5">
          <div aria-live="polite">
            {conflicted && (
              <div className="mb-2.5">
                <div id={conflictId} className="text-sm text-vermilion-deep">
                  {serverConflict ? (
                    <p>{serverConflict}</p>
                  ) : (
                    <>
                      {overlapping.length > 0 && (
                        <p>
                          跟{' '}
                          {overlapping.map((s, i) => (
                            <span key={s.id}>
                              {i > 0 && '、'}
                              <button
                                type="button"
                                onClick={() => host.open({ mode: 'slot', date: s.date, slotId: s.id })}
                                className="text-link tabular-nums"
                              >
                                {rangeText(s)}
                              </button>
                            </span>
                          ))}{' '}
                          重疊
                        </p>
                      )}
                      {blocked && scheduleHits.map((h) => <p key={h.id}>跟內部行程重疊：{scheduleLabel(h)}</p>)}
                    </>
                  )}
                </div>
                {gap && (
                  <button type="button" onClick={() => applyGap(gap)} className="btn btn-outline btn-sm mt-1.5 tabular-nums">
                    改成 {rangeText(gap)}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending || conflicted}
              aria-busy={pending || undefined}
              aria-describedby={conflicted ? conflictId : undefined}
              className="btn btn-primary btn-sm"
            >
              {isNew ? (pending ? '建立中' : '建立時段') : pending ? '儲存中' : '儲存'}
            </button>
            <button type="button" onClick={() => host.open({ mode: 'day', date: panelDate })} className="btn btn-outline btn-sm">
              取消
            </button>
          </div>
        </div>

        {slot && (
          <div className="flex flex-col items-start gap-2 border-t border-line pt-3">
            <button
              type="button"
              onClick={() => host.open({ mode: 'copy', date: slot.date, slotIds: [slot.id] })}
              className="btn btn-outline btn-sm"
            >
              複製到其他日期
            </button>
            {slot.deletable ? (
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null)
                  setConfirmDelete(true)
                }}
                className="btn btn-line btn-sm"
              >
                刪除
              </button>
            ) : (
              <p className={HELP}>有過預約紀錄，不能刪除。</p>
            )}
          </div>
        )}
      </form>

      {slot && (
        <ConfirmDialog
          open={confirmDelete}
          title="刪除這個時段？"
          description={`${formatShortDay(slot.date)} ${slot.startTime}–${slot.endTime}`}
          confirmLabel="刪除"
          tone="danger"
          error={deleteError ?? undefined}
          onConfirm={doDelete}
          onCancel={() => {
            if (!remove.isPending) setConfirmDelete(false)
          }}
        />
      )}
    </div>
  )
}
