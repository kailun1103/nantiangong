import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useInternalSchedule, useCreateInternalSchedule, useDeleteInternalSchedule, useUpdateInternalSchedule } from '../../../../hooks/admin/booking/useInternalSchedules'
import { usePatchSlot, useSlotList } from '../../../../hooks/admin/booking/useSlots'
import type { CreateInternalScheduleInput, InternalSchedule } from '../../../../hooks/admin/booking/types'
import { ApiError } from '../../../../lib/api/errors'
import { textLength } from '../../../../lib/textLength'
import ConfirmDialog from '../../ui/ConfirmDialog'
import LoadingState from '../../ui/LoadingState'
import { focusFirstError, focusFirstErrorSoon } from '../../ui/focusFirstError'
import { bookingErrorMessage, isStaleError } from '../bookingErrors'
import { formatMonthDay, formatShortDay } from './daySummary'
import { overlaps, shiftEnd } from './time'
import { FIELD_CLASS, TimeSelect } from './TimeSelect'
import type { CalendarPreview, PanelHost, SchedulePanelProps } from './types'

/*
 * 內部行程面板：新增、修改、刪除只有後台看得到的行程（標題、日期、整天或起訖時間、備註）。
 * 行程的時間內不能再建立新時段；已有的時段不會自動關閉，表單下方列出重疊的時段並可一併關閉。
 * 成功後提示訊息附「復原」：新增→刪除、修改→改回、刪除→重新建立。
 */

const SCHEDULE_TITLE_MAX = 60
const SCHEDULE_NOTE_MAX = 500
const DEFAULT_START = '13:00'
const DEFAULT_END = '17:00'
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
/** 版本衝突（與時段面板相同的寫法） */
const STALE_TEXT = '這個行程剛被其他人更新，修改還沒儲存。'
const TEXTAREA_CLASS =
  'w-full min-w-0 resize-y rounded-[2px] border border-line-strong bg-white px-2 py-2 text-ink hover:border-ink-muted focus-visible:border-vermilion aria-[invalid=true]:border-vermilion'

interface ScheduleFormValues {
  title: string
  date: string
  allDay: boolean
  startTime: string
  endTime: string
  note: string
}

type ScheduleField = 'title' | 'date' | 'startTime' | 'endTime' | 'note'
type ScheduleErrors = Partial<Record<ScheduleField, string>>

const FIELD_ORDER: ScheduleField[] = ['title', 'date', 'startTime', 'endTime', 'note']

function newValues(date: string): ScheduleFormValues {
  return { title: '', date, allDay: false, startTime: DEFAULT_START, endTime: DEFAULT_END, note: '' }
}

function scheduleValues(schedule: InternalSchedule): ScheduleFormValues {
  return {
    title: schedule.title,
    date: schedule.date,
    allDay: schedule.allDay,
    startTime: schedule.startTime ?? DEFAULT_START,
    endTime: schedule.endTime ?? DEFAULT_END,
    note: schedule.note ?? '',
  }
}

/** 整天時起訖時間不使用，比較是否修改過時不算 */
function sameValues(a: ScheduleFormValues, b: ScheduleFormValues): boolean {
  if (a.title !== b.title || a.date !== b.date || a.allDay !== b.allDay || a.note !== b.note) return false
  return a.allDay || (a.startTime === b.startTime && a.endTime === b.endTime)
}

function validate(values: ScheduleFormValues): ScheduleErrors {
  const errors: ScheduleErrors = {}
  const title = values.title.trim()
  if (!title) errors.title = '請填寫標題'
  else if (textLength(title) > SCHEDULE_TITLE_MAX) errors.title = `標題請在 ${SCHEDULE_TITLE_MAX} 字以內`
  if (!ISO_DATE.test(values.date)) errors.date = '請選擇日期'
  if (!values.allDay) {
    if (!values.startTime) errors.startTime = '請選擇開始時間'
    if (!values.endTime) errors.endTime = '請選擇結束時間'
    else if (values.startTime && values.endTime <= values.startTime) errors.endTime = '結束時間要晚於開始時間'
  }
  if (textLength(values.note.trim()) > SCHEDULE_NOTE_MAX) errors.note = `備註請在 ${SCHEDULE_NOTE_MAX} 字以內`
  return errors
}

function hasErrors(errors: ScheduleErrors): boolean {
  return Object.values(errors).some(Boolean)
}

/** 送出的內容：整天不帶起訖時間；備註去掉前後空白，空白送 null */
function toInput(values: ScheduleFormValues): CreateInternalScheduleInput {
  return {
    title: values.title.trim(),
    note: values.note.trim() || null,
    date: values.date,
    allDay: values.allDay,
    ...(values.allDay ? {} : { startTime: values.startTime, endTime: values.endTime }),
  }
}

/** 已存在行程的內容（復原修改、重新建立用） */
function scheduleInput(schedule: InternalSchedule): CreateInternalScheduleInput {
  return {
    title: schedule.title,
    note: schedule.note,
    date: schedule.date,
    allDay: schedule.allDay,
    ...(schedule.allDay || !schedule.startTime || !schedule.endTime ? {} : { startTime: schedule.startTime, endTime: schedule.endTime }),
  }
}

/** 伺服器的欄位錯誤對到表單欄位；對不到的回傳 null，改顯示整體訊息 */
function mapFieldErrors(error: unknown): ScheduleErrors | null {
  if (!(error instanceof ApiError)) return null
  const mapped: ScheduleErrors = {}
  for (const field of FIELD_ORDER) {
    if (error.fieldErrors[field]) mapped[field] = error.fieldErrors[field]
  }
  return hasErrors(mapped) ? mapped : null
}

function previewOf(values: Pick<ScheduleFormValues, 'date' | 'allDay' | 'startTime' | 'endTime'>, scheduleId: string | undefined): CalendarPreview | null {
  if (!ISO_DATE.test(values.date)) return null
  const id = scheduleId ? { scheduleId } : {}
  if (values.allDay) return { kind: 'schedule', date: values.date, allDay: true, ...id }
  if (!values.startTime || !values.endTime || values.endTime <= values.startTime) return null
  return { kind: 'schedule', date: values.date, allDay: false, startTime: values.startTime, endTime: values.endTime, ...id }
}

function safeMonthDay(date: string): string {
  try {
    return formatMonthDay(date)
  } catch {
    return date
  }
}

export function SchedulePanel({ host, state }: SchedulePanelProps) {
  const hostRef = useRef(host)
  useEffect(() => {
    hostRef.current = host
  })
  // 離開面板時清掉預覽與未儲存狀態
  useEffect(
    () => () => {
      hostRef.current.setPreview(null)
      hostRef.current.setDirty(false)
    },
    [],
  )

  const scheduleId = state.scheduleId
  // 刪除中不再取得這個行程：刪除後重新取得會變成「找不到」，表單消失，提示訊息與回到這天也跟著不見
  const [deleting, setDeleting] = useState(false)
  const query = useInternalSchedule(deleting ? undefined : scheduleId)
  // 最後一次取得的行程（刪除中查詢停用時表單仍顯示）
  const [shown, setShown] = useState(query.data)
  if (query.data && query.data !== shown) setShown(query.data)
  const [formKey, setFormKey] = useState(0)

  if (!scheduleId) {
    return <ScheduleForm key="new" host={host} hostRef={hostRef} state={state} />
  }

  if (!shown) {
    return (
      <div className="flex flex-col gap-1">
        <PanelHead host={host} date={state.date} />
        <p className="text-sm text-ink-muted">內部行程（只有後台看得到）</p>
        {query.error ? (
          <div role="alert" className="mt-3 flex flex-col items-start gap-3">
            <p className="text-ink-soft">{bookingErrorMessage(query.error)}</p>
            <button type="button" onClick={() => void query.refetch()} className="btn btn-outline btn-sm">
              重新載入
            </button>
          </div>
        ) : (
          <LoadingState />
        )}
      </div>
    )
  }

  return (
    <ScheduleForm
      key={`${scheduleId}:${formKey}`}
      host={host}
      hostRef={hostRef}
      state={state}
      schedule={shown}
      onDeleting={setDeleting}
      onStale={() => void query.refetch()}
      onReload={() => setFormKey((k) => k + 1)}
    />
  )
}

function PanelHead({ host, date }: { host: PanelHost; date: string }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-2">
      <button type="button" onClick={() => host.open({ mode: 'day', date })} className="py-1.5 text-ink-soft hover:text-vermilion">
        ‹ {safeMonthDay(date)}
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

interface ScheduleFormProps {
  host: PanelHost
  hostRef: { readonly current: PanelHost }
  state: SchedulePanelProps['state']
  /** 修改既有行程；未提供時為新增 */
  schedule?: InternalSchedule
  /** 刪除中（停止重新取得這個行程） */
  onDeleting?: (deleting: boolean) => void
  /** 版本衝突：重新取得行程 */
  onStale?: () => void
  /** 捨棄修改，以最新資料重新開始 */
  onReload?: () => void
}

function ScheduleForm({ host, hostRef, state, schedule, onDeleting, onStale, onReload }: ScheduleFormProps) {
  const id = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const isNew = !schedule
  // 表單開啟時的行程：儲存帶這個版本（背景重新取得到別人的修改時會得到版本衝突，不會直接蓋掉）
  const [opened] = useState(schedule)
  const [initial, setInitial] = useState(() => (schedule ? scheduleValues(schedule) : newValues(state.date)))
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<ScheduleErrors>({})
  const [message, setMessage] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const [closeMessage, setCloseMessage] = useState<string | null>(null)

  const create = useCreateInternalSchedule()
  const update = useUpdateInternalSchedule()
  const remove = useDeleteInternalSchedule()
  const patchSlot = usePatchSlot()

  // 新增時點日曆其他日期：日期跟著換，其他欄位保留
  const [syncedDate, setSyncedDate] = useState(state.date)
  if (isNew && state.date !== syncedDate) {
    setSyncedDate(state.date)
    setValues((v) => ({ ...v, date: state.date }))
    setInitial((v) => ({ ...v, date: state.date }))
  }

  const dirty = !sameValues(values, initial)
  const pending = create.isPending || update.isPending

  useEffect(() => {
    hostRef.current.setDirty(dirty)
  }, [dirty, hostRef])

  // 日曆上的虛線預覽，跟著日期與時間更新
  const scheduleId = schedule?.id
  const { date, allDay, startTime, endTime } = values
  useEffect(() => {
    hostRef.current.setPreview(previewOf({ date, allDay, startTime, endTime }, scheduleId))
  }, [date, allDay, startTime, endTime, scheduleId, hostRef])

  // 同一天已有的時段中與行程時間重疊的（整天＝全部）
  const validDate = ISO_DATE.test(values.date)
  const slotQuery = useSlotList({ from: values.date, to: values.date }, { enabled: validDate })
  const validRange = values.allDay || (Boolean(values.startTime) && Boolean(values.endTime) && values.endTime > values.startTime)
  const overlapping =
    validDate && validRange
      ? (slotQuery.data ?? []).filter(
          (slot) => slot.date === values.date && (values.allDay || overlaps({ startTime: values.startTime, endTime: values.endTime }, slot)),
        )
      : []
  const openOverlapping = overlapping.filter((slot) => slot.isOpen)

  function change<K extends keyof ScheduleFormValues>(key: K, value: ScheduleFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }))
    if (key !== 'allDay' && errors[key as ScheduleField]) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  function changeStart(start: string) {
    setValues((v) => ({ ...v, startTime: start, endTime: shiftEnd(v, start) || (v.endTime > start ? v.endTime : '') }))
    if (errors.startTime || errors.endTime) setErrors((e) => ({ ...e, startTime: undefined, endTime: undefined }))
  }

  function finish(date: string) {
    host.setDirty(false)
    host.open({ mode: 'day', date })
  }

  function failed(error: unknown) {
    if (isStaleError(error)) {
      setStale(true)
      onStale?.()
      return
    }
    const mapped = mapFieldErrors(error)
    if (mapped) {
      setErrors(mapped)
      focusFirstErrorSoon(() => formRef.current)
      return
    }
    setMessage(bookingErrorMessage(error))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    const next = validate(values)
    setErrors(next)
    setMessage(null)
    if (hasErrors(next)) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    const input = toInput(values)
    if (!schedule) {
      create.mutate(input, {
        onSuccess: (created) => {
          host.notify(`已新增內部行程「${created.title}」`, {
            undo: async () => {
              await remove.mutateAsync({ id: created.id, expectedVersion: created.version })
            },
          })
          finish(created.date)
        },
        onError: failed,
      })
      return
    }
    const before = opened ?? schedule
    update.mutate(
      { id: before.id, payload: { expectedVersion: before.version, ...input } },
      {
        onSuccess: (saved) => {
          host.notify(`已儲存內部行程「${saved.title}」`, {
            undo: async () => {
              await update.mutateAsync({ id: saved.id, payload: { expectedVersion: saved.version, ...scheduleInput(before) } })
            },
          })
          finish(saved.date)
        },
        onError: failed,
      },
    )
  }

  function deleteSchedule() {
    if (!schedule || remove.isPending) return
    setDeleteError(null)
    onDeleting?.(true)
    remove.mutate(
      { id: schedule.id, expectedVersion: schedule.version },
      {
        onSuccess: () => {
          setConfirmDelete(false)
          host.notify(`已刪除內部行程「${schedule.title}」`, {
            undo: async () => {
              await create.mutateAsync(scheduleInput(schedule))
            },
          })
          finish(schedule.date)
        },
        onError: (error) => {
          onDeleting?.(false)
          if (isStaleError(error)) {
            setConfirmDelete(false)
            setStale(true)
            onStale?.()
            return
          }
          setDeleteError(bookingErrorMessage(error))
        },
      },
    )
  }

  async function closeOverlapping() {
    const targets = openOverlapping
    if (closing || targets.length === 0) return
    setClosing(true)
    setCloseMessage(null)
    const results = await Promise.allSettled(
      targets.map((slot) => patchSlot.mutateAsync({ id: slot.id, payload: { expectedVersion: slot.version, isOpen: false } })),
    )
    setClosing(false)
    const closed = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    const rejected = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []))
    if (closed.length > 0) {
      hostRef.current.notify(`已關閉 ${closed.length} 個時段`, {
        undo: async () => {
          await Promise.all(
            closed.map((slot) => patchSlot.mutateAsync({ id: slot.id, payload: { expectedVersion: slot.version, isOpen: true } })),
          )
        },
      })
    }
    if (rejected.length > 0) setCloseMessage(`${rejected.length} 個時段沒有關閉：${bookingErrorMessage(rejected[0])}`)
  }

  const errorId = (field: ScheduleField) => `${id}-${field}-error`
  const fieldProps = (field: ScheduleField) => ({
    'aria-invalid': errors[field] ? (true as const) : undefined,
    'aria-describedby': errors[field] ? errorId(field) : undefined,
  })
  const errorText = (field: ScheduleField) =>
    errors[field] ? (
      <p id={errorId(field)} className="mt-1 text-[0.9375rem] text-vermilion">
        {errors[field]}
      </p>
    ) : null
  const counter = (value: string, max: number) => {
    const count = textLength(value.trim())
    return (
      <span className={`text-sm tabular-nums ${count > max ? 'text-vermilion' : 'text-ink-muted'}`}>
        {count}／{max}
      </span>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <PanelHead host={host} date={state.date} />
      <p className="text-sm text-ink-muted">內部行程（只有後台看得到）</p>
      <h2 tabIndex={-1} className="text-xl leading-snug font-medium focus:outline-none">
        {schedule ? schedule.title : '新增內部行程'}
        {dirty && <span className="ml-2.5 align-[3px] text-sm font-normal text-ink-muted">未儲存</span>}
      </h2>

      {stale && (
        <div role="alert" className="mt-2 flex flex-col items-start gap-2 text-[0.9375rem] text-vermilion">
          <p>{STALE_TEXT}</p>
          {onReload && (
            <button type="button" onClick={onReload} className="btn btn-outline btn-sm">
              載入最新資料
            </button>
          )}
        </div>
      )}

      <form ref={formRef} onSubmit={submit} noValidate className="mt-3 flex flex-col gap-4">
        <div>
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <label htmlFor={`${id}-title`} className="font-medium">
              標題
            </label>
            {counter(values.title, SCHEDULE_TITLE_MAX)}
          </div>
          <input
            id={`${id}-title`}
            value={values.title}
            onChange={(e) => change('title', e.target.value)}
            aria-required
            {...fieldProps('title')}
            className={FIELD_CLASS}
          />
          {errorText('title')}
        </div>

        <div>
          <label htmlFor={`${id}-date`} className="mb-1 block font-medium">
            日期
          </label>
          <input
            id={`${id}-date`}
            type="date"
            value={values.date}
            onChange={(e) => change('date', e.target.value)}
            {...fieldProps('date')}
            className={FIELD_CLASS}
          />
          {errorText('date')}

          {!values.allDay && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div>
                <label htmlFor={`${id}-start`} className="mb-1 block font-medium">
                  開始
                </label>
                <TimeSelect
                  id={`${id}-start`}
                  value={values.startTime}
                  onChange={changeStart}
                  invalid={Boolean(errors.startTime)}
                  describedBy={errors.startTime ? errorId('startTime') : undefined}
                />
              </div>
              <div>
                <label htmlFor={`${id}-end`} className="mb-1 block font-medium">
                  結束
                </label>
                <TimeSelect
                  id={`${id}-end`}
                  value={values.endTime}
                  after={values.startTime || undefined}
                  onChange={(end) => change('endTime', end)}
                  invalid={Boolean(errors.endTime)}
                  describedBy={errors.endTime ? errorId('endTime') : undefined}
                />
              </div>
            </div>
          )}
          {!values.allDay && errorText('startTime')}
          {!values.allDay && errorText('endTime')}

          <label className="mt-2 inline-flex min-h-9 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={values.allDay}
              onChange={(e) => change('allDay', e.target.checked)}
              className="size-[1.125rem] accent-vermilion"
            />
            整天
          </label>

          {overlapping.length > 0 && (
            <div className="mt-2 flex flex-col items-start gap-2 text-[0.9375rem] text-ink-soft">
              <p>這段時間已有 {overlapping.length} 個時段，不會自動關閉。</p>
              {openOverlapping.length > 0 && (
                <button
                  type="button"
                  onClick={() => void closeOverlapping()}
                  disabled={closing}
                  aria-busy={closing || undefined}
                  className="btn btn-outline btn-sm"
                >
                  一併關閉這 {openOverlapping.length} 個時段
                </button>
              )}
            </div>
          )}
          {closeMessage && (
            <p role="alert" className="mt-2 text-[0.9375rem] text-vermilion">
              {closeMessage}
            </p>
          )}
        </div>

        <div>
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <label htmlFor={`${id}-note`} className="font-medium">
              備註
            </label>
            {counter(values.note, SCHEDULE_NOTE_MAX)}
          </div>
          <textarea
            id={`${id}-note`}
            rows={3}
            value={values.note}
            onChange={(e) => change('note', e.target.value)}
            {...fieldProps('note')}
            className={TEXTAREA_CLASS}
          />
          {errorText('note')}
        </div>

        {message && (
          <p role="alert" className="text-[0.9375rem] text-vermilion">
            {message}
          </p>
        )}

        <div className="flex gap-2 border-t border-line pt-3">
          <button type="submit" disabled={pending} aria-busy={pending || undefined} className="btn btn-primary btn-sm">
            {isNew ? '建立' : '儲存'}
          </button>
          <button type="button" onClick={() => host.open({ mode: 'day', date: state.date })} className="btn btn-outline btn-sm">
            取消
          </button>
        </div>
      </form>

      {schedule && (
        <div className="mt-3 border-t border-line pt-3">
          <button
            type="button"
            onClick={() => {
              setDeleteError(null)
              setConfirmDelete(true)
            }}
            className="btn btn-danger btn-sm"
          >
            刪除
          </button>
          <ConfirmDialog
            open={confirmDelete}
            title="刪除這個行程？"
            description={`${formatShortDay(schedule.date)} ${schedule.title}`}
            confirmLabel="刪除"
            tone="danger"
            error={deleteError}
            onConfirm={deleteSchedule}
            onCancel={() => {
              if (!remove.isPending) setConfirmDelete(false)
            }}
          />
        </div>
      )}
    </div>
  )
}
