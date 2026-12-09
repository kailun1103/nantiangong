import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Copy, X } from 'lucide-react'
import { addDays, diffDays, formatDate, taipeiToday } from '../../../lib/date'
import { useCopySlot, useSlotCopyPreview } from '../../../hooks/admin/booking/useSlots'
import type { AdminSlotDetail, SlotCopyItem, SlotCopyItemStatus, SlotCopyResult } from '../../../hooks/admin/booking/types'
import StatusBadge, { type StatusTone } from '../ui/StatusBadge'
import { useToast } from '../ui/useToast'
import { bookingErrorMessage } from './bookingErrors'
import { slotClock, weekdayLabel, weeklyDates } from './slotUtils'

interface Props {
  source: AdminSlotDetail
}

/** 與 API 的 SLOT_COPY_MAX_TARGET_DATES 相同 */
const MAX_DATES = 62

const STATUS_LABELS: Record<SlotCopyItemStatus, { label: string; tone: StatusTone }> = {
  READY: { label: '可建立', tone: 'success' },
  CREATED: { label: '已建立', tone: 'success' },
  CONFLICT: { label: '時間重疊', tone: 'danger' },
  INVALID: { label: '無法建立', tone: 'muted' },
}

function CopyItemRow({ item, onRemove }: { item: SlotCopyItem; onRemove?: () => void }) {
  const status = STATUS_LABELS[item.status]
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <span className="min-w-[11rem] tabular-nums">
        {formatDate(item.targetDate)} {item.startTime}–{item.endTime}
      </span>
      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      {item.message && <span className="text-[0.9375rem] text-ink-soft">{item.message}</span>}
      {item.conflictSlotIds.map((conflictId, index) => (
        <Link key={conflictId} to={`/admin/slots/${conflictId}`} className="text-link text-[0.9375rem]">
          查看重疊時段{item.conflictSlotIds.length > 1 ? ` ${index + 1}` : ''}
        </Link>
      ))}
      {item.createdSlotId && (
        <Link to={`/admin/slots/${item.createdSlotId}`} className="text-link ml-auto">
          查看
        </Link>
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} className="ml-auto inline-flex size-9 items-center justify-center text-ink-muted hover:text-vermilion">
          <X size={16} aria-hidden="true" />
          <span className="sr-only">移除 {formatDate(item.targetDate)}</span>
        </button>
      )}
    </li>
  )
}

/**
 * 複製時段設定到多個日期：加入日期後由後端預覽（dryRun）每個日期能否建立，
 * 確認後只送出可建立的日期，並逐筆顯示結果。只複製時刻、長度、名額、開放狀態、服務與內部說明，不複製預約。
 */
export default function SlotCopyPanel({ source }: Props) {
  const id = useId()
  const toast = useToast()
  const today = taipeiToday()
  const clock = slotClock(source)
  const [dates, setDates] = useState<string[]>([])
  const [dateInput, setDateInput] = useState('')
  const [weeks, setWeeks] = useState('4')
  const [inputError, setInputError] = useState<string | null>(null)
  const [result, setResult] = useState<SlotCopyResult | null>(null)
  const copy = useCopySlot()

  const sorted = useMemo(() => [...new Set(dates)].sort(), [dates])
  const preview = useSlotCopyPreview(source.id, sorted)
  // 預覽資料對應目前的日期組合才使用（換日期時舊預覽只作背景顯示）
  const previewItems = preview.data && !preview.isPlaceholderData ? preview.data.items : []
  const ready = previewItems.filter((item) => item.status === 'READY')

  function addDates(next: string[]) {
    setResult(null)
    copy.reset()
    const merged = [...new Set([...dates, ...next])]
    if (merged.length > MAX_DATES) {
      setInputError(`一次最多 ${MAX_DATES} 個日期`)
      return
    }
    setInputError(null)
    setDates(merged)
  }

  function removeDate(date: string) {
    setResult(null)
    setDates((current) => current.filter((d) => d !== date))
  }

  function addOne() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
      setInputError('請先選擇日期')
      return
    }
    if (dateInput < today) {
      setInputError('請選擇今天以後的日期')
      return
    }
    addDates([dateInput])
    setDateInput('')
  }

  function addWeekly() {
    const count = Number(weeks)
    if (!Number.isInteger(count) || count < 1 || count > 12) {
      setInputError('週數請填 1～12')
      return
    }
    // 從來源時段之後、今天之後的第一個同一星期幾開始
    let first = addDays(clock.date, 7)
    if (first <= today) first = addDays(first, (Math.floor(diffDays(first, today) / 7) + 1) * 7)
    addDates(weeklyDates(first, count))
  }

  function submit() {
    if (ready.length === 0 || copy.isPending) return
    copy.mutate(
      { sourceSlotIds: [source.id], targetDates: ready.map((item) => item.targetDate), dryRun: false },
      {
        onSuccess: (data) => {
          setResult(data)
          const created = new Set(data.items.filter((item) => item.status === 'CREATED').map((item) => item.targetDate))
          setDates((current) => current.filter((d) => !created.has(d)))
          if (data.okCount > 0) {
            toast.success(`已建立 ${data.okCount} 個時段`, data.failedCount > 0 ? '部分日期未建立，請查看逐筆結果。' : undefined)
          }
        },
      },
    )
  }

  return (
    <section aria-labelledby={`${id}-title`} className="border border-line p-4 md:p-6">
      <h2 id={`${id}-title`} className="font-sans text-lg font-medium tracking-[0.04em]">
        複製到其他日期
      </h2>
      <p className="mt-1 text-ink-soft">
        以這個時段的設定（{clock.start}–{clock.end}、接受服務、名額 {source.capacity}、{source.isOpen ? '開放' : '關閉'}、內部說明）在其他日期建立新時段。不會複製任何預約。
      </p>

      <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-end">
        <div>
          <label htmlFor={`${id}-date`} className="font-medium">
            加入日期
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id={`${id}-date`}
              type="date"
              min={today}
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              aria-invalid={inputError ? true : undefined}
              aria-describedby={inputError ? `${id}-error` : undefined}
              className="h-11 rounded-[2px] border border-line-strong bg-white px-2"
            />
            <button type="button" onClick={addOne} className="btn btn-outline btn-sm">
              加入
            </button>
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-weeks`} className="font-medium">
            或每{weekdayLabel(clock.date)}連續加入
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <input
              id={`${id}-weeks`}
              type="number"
              min={1}
              max={12}
              value={weeks}
              onChange={(e) => setWeeks(e.target.value)}
              className="h-11 w-20 rounded-[2px] border border-line-strong bg-white px-2"
            />
            <span>週</span>
            <button type="button" onClick={addWeekly} className="btn btn-outline btn-sm">
              加入
            </button>
          </div>
        </div>
      </div>
      {inputError && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-[0.9375rem] text-vermilion">
          {inputError}
        </p>
      )}

      {sorted.length > 0 && (
        <div className="mt-5">
          <h3 className="font-medium">預覽（{sorted.length} 個日期）</h3>
          {preview.isError && previewItems.length === 0 ? (
            <p role="alert" className="mt-2 text-vermilion">
              無法檢查這些日期：{bookingErrorMessage(preview.error)}
              <button type="button" onClick={() => void preview.refetch()} className="text-link ml-2">
                重試
              </button>
            </p>
          ) : previewItems.length === 0 ? (
            <p role="status" className="mt-2 text-ink-muted">
              正在檢查與既有時段是否重疊…
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {previewItems.map((item) => (
                <CopyItemRow key={item.targetDate} item={item} onRemove={() => removeDate(item.targetDate)} />
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={submit} disabled={ready.length === 0 || copy.isPending} aria-busy={copy.isPending} className="btn btn-primary btn-sm">
              <Copy size={16} aria-hidden="true" />
              {copy.isPending ? '建立中…' : `建立 ${ready.length} 個時段`}
            </button>
            {ready.length < previewItems.length && <span className="text-[0.9375rem] text-ink-muted">重疊或無法建立的日期不會送出。</span>}
          </div>
        </div>
      )}

      {copy.isError && (
        <p role="alert" className="mt-4 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          {bookingErrorMessage(copy.error)}
        </p>
      )}

      {result && (
        <div role="status" className="mt-5">
          <h3 className="font-medium">
            逐筆結果：建立 {result.okCount} 筆{result.failedCount > 0 ? `，未建立 ${result.failedCount} 筆` : ''}
          </h3>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {result.items.map((item) => (
              <CopyItemRow key={`${item.targetDate}-${item.sourceSlotId}`} item={item} />
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
