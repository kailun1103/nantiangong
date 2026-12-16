import { useId } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { AdminBookingService } from '../../../../hooks/admin/booking/types'
import type { CalendarView } from './types'
import { navLabels, rangeTitle, rangeTitleShort } from './useWorkspaceUrl'

const VIEW_LABELS: Array<[CalendarView, string]> = [
  ['month', '月'],
  ['week', '週'],
  ['day', '日'],
  ['list', '列表'],
]

interface Props {
  view: CalendarView
  cursor: string
  services: AdminBookingService[]
  serviceId: string | null
  onViewChange(view: CalendarView): void
  onNavigate(delta: -1 | 1): void
  onToday(): void
  onServiceChange(serviceId: string | null): void
}

/** 日曆工具列：顯示方式、前後切換、今天、目前範圍與服務篩選 */
export function WorkspaceToolbar({ view, cursor, services, serviceId, onViewChange, onNavigate, onToday, onServiceChange }: Props) {
  const id = useId()
  const labels = navLabels(view)
  return (
    <div data-workspace-toolbar="" className="mb-3.5 flex flex-wrap items-center gap-x-5 gap-y-3">
      <div role="group" aria-label="顯示方式" className="inline-flex border border-line-strong">
        {VIEW_LABELS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={view === value}
            onClick={() => onViewChange(value)}
            className={`min-h-10 border-line-strong px-4 whitespace-nowrap not-first:border-l ${view === value ? 'bg-ink text-paper' : 'bg-white hover:bg-paper-2'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onNavigate(-1)}
          className="inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong bg-white hover:border-ink"
        >
          <ChevronLeft size={18} aria-hidden="true" />
          <span className="sr-only">{labels.prev}</span>
        </button>
        {/* 手機畫面顯示短標題（不會折成兩行）；讀屏一律讀完整日期 */}
        <h2 aria-live="polite" className="mx-1.5 text-center font-sans text-base font-medium whitespace-nowrap tabular-nums sm:min-w-[11.5em] sm:text-lg">
          <span aria-hidden="true" className="sm:hidden">{rangeTitleShort(view, cursor)}</span>
          <span className="max-sm:sr-only">{rangeTitle(view, cursor)}</span>
        </h2>
        <button
          type="button"
          onClick={() => onNavigate(1)}
          className="inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong bg-white hover:border-ink"
        >
          <ChevronRight size={18} aria-hidden="true" />
          <span className="sr-only">{labels.next}</span>
        </button>
        <button type="button" onClick={onToday} className="ml-1 min-h-10 rounded-[2px] border border-line-strong bg-white px-3 whitespace-nowrap hover:border-ink">
          今天
        </button>
      </div>

      <div className="flex min-w-0 items-center gap-2 sm:ml-auto">
        <label htmlFor={`${id}-service`} className="shrink-0 font-medium whitespace-nowrap">
          服務
        </label>
        <select
          id={`${id}-service`}
          value={serviceId ?? ''}
          onChange={(e) => onServiceChange(e.target.value || null)}
          className="h-10 max-w-full min-w-0 rounded-[2px] border border-line-strong bg-white px-2"
        >
          <option value="">全部服務</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
          {/* 網址指定的服務不在清單（例如已刪除）時仍顯示，使用者看得出目前在篩選 */}
          {serviceId && services.length > 0 && !services.some((s) => s.id === serviceId) && <option value={serviceId}>已不存在的服務</option>}
        </select>
      </div>
    </div>
  )
}
