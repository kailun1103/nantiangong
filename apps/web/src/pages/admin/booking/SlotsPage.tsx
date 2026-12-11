import { useId } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CalendarDays, List, Plus } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import { addDays, formatDate, taipeiToday } from '../../../lib/date'
import { useBookingServices } from '../../../hooks/admin/booking/useBookingServices'
import { useSlotList } from '../../../hooks/admin/booking/useSlots'
import type { AdminSlot } from '../../../hooks/admin/booking/types'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import DataTable, { type DataTableColumn } from '../../../components/admin/ui/DataTable'
import QueryState from '../../../components/admin/ui/QueryState'
import { formatAdminDateTime, formatCalendarDay } from '../../../components/admin/ui/format'
import SlotCalendar from '../../../components/admin/booking/SlotCalendar'
import { SlotOpenBadge, SlotServices, SlotUsage } from '../../../components/admin/booking/SlotBits'
import { groupSlotsByDate, isMonth, monthGrid, monthOf, slotClock } from '../../../components/admin/booking/slotUtils'

export function meta() {
  return adminMeta('時段設定')
}

type View = 'calendar' | 'list'
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
/** 列表預設顯示今天起 30 天 */
const LIST_DEFAULT_DAYS = 30

function SlotTimeCell({ slot }: { slot: AdminSlot }) {
  const { date, start, end } = slotClock(slot)
  return (
    <span className="tabular-nums">
      {formatCalendarDay(date)} {start}–{end}
    </span>
  )
}

export default function SlotsPage() {
  const id = useId()
  const [params, setParams] = useSearchParams()
  const today = taipeiToday()
  const view: View = params.get('view') === 'list' ? 'list' : 'calendar'
  const monthParam = params.get('month') ?? ''
  const month = isMonth(monthParam) ? monthParam : monthOf(today)
  const dayParam = params.get('day') ?? ''
  const selectedDay = ISO_DATE.test(dayParam) ? dayParam : ''
  const fromParam = params.get('from') ?? ''
  const toParam = params.get('to') ?? ''
  const listFrom = ISO_DATE.test(fromParam) ? fromParam : today
  const listTo = ISO_DATE.test(toParam) ? toParam : addDays(today, LIST_DEFAULT_DAYS)
  const serviceId = params.get('serviceId') ?? ''
  const services = useBookingServices()

  const grid = monthGrid(month)
  const range =
    view === 'calendar' ? { from: grid[0][0], to: grid[grid.length - 1][6] } : { from: listFrom, to: listTo < listFrom ? listFrom : listTo }
  const slots = useSlotList({ ...range, ...(serviceId ? { serviceId } : {}) })

  function setParam(updates: Record<string, string>, replace = false) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        for (const [key, value] of Object.entries(updates)) {
          if (value) next.set(key, value)
          else next.delete(key)
        }
        return next
      },
      { replace, preventScrollReset: true },
    )
  }

  const newSlotHref = `/admin/slots/new${selectedDay && selectedDay >= today ? `?date=${selectedDay}` : ''}`
  const serviceName = services.data?.find((s) => s.id === serviceId)?.name

  const columns: DataTableColumn<AdminSlot>[] = [
    { key: 'time', header: '日期時間', cell: (slot) => <SlotTimeCell slot={slot} /> },
    { key: 'services', header: '接受服務', cell: (slot) => <SlotServices slot={slot} /> },
    { key: 'usage', header: '已預約／名額', cell: (slot) => <SlotUsage slot={slot} /> },
    { key: 'open', header: '狀態', cell: (slot) => <SlotOpenBadge isOpen={slot.isOpen} /> },
    { key: 'note', header: '內部說明', cell: (slot) => (slot.internalNote ? <span className="text-ink-soft">{slot.internalNote}</span> : <span className="text-ink-muted">—</span>) },
    { key: 'updated', header: '最後更新', cell: (slot) => <span className="text-ink-soft">{formatAdminDateTime(slot.updatedAt)}</span> },
  ]

  const editLink = (slot: AdminSlot) => (
    <Link to={`/admin/slots/${slot.id}`} className="btn btn-outline btn-sm">
      編輯<span className="sr-only">時段 {formatCalendarDay(slot.date)} {slot.startTime}–{slot.endTime}</span>
    </Link>
  )

  return (
    <>
      <AdminPageHeader
        title="時段設定"
        description="時段由宮方手動建立，所有服務共用同一組接待資源，時段之間不能重疊（可前後相接）。民眾只能預約「開放」且接受該服務、仍有名額的時段。"
        actions={
          <Link to={newSlotHref} className="btn btn-primary btn-sm">
            <Plus size={16} aria-hidden="true" />
            新增時段
          </Link>
        }
      />

      <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div role="group" aria-label="顯示方式" className="inline-flex w-fit border border-line-strong">
          <button
            type="button"
            aria-pressed={view === 'calendar'}
            onClick={() => setParam({ view: '' })}
            className={`inline-flex min-h-10 items-center gap-1.5 px-3 ${view === 'calendar' ? 'bg-ink text-paper' : 'hover:bg-paper-2'}`}
          >
            <CalendarDays size={16} aria-hidden="true" />
            日曆
          </button>
          <button
            type="button"
            aria-pressed={view === 'list'}
            onClick={() => setParam({ view: 'list' })}
            className={`inline-flex min-h-10 items-center gap-1.5 px-3 ${view === 'list' ? 'bg-ink text-paper' : 'hover:bg-paper-2'}`}
          >
            <List size={16} aria-hidden="true" />
            列表
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          {view === 'list' && (
            <fieldset>
              <legend className="font-medium">日期範圍</legend>
              <div className="mt-1.5 flex items-center gap-2">
                <label htmlFor={`${id}-from`} className="sr-only">
                  起日
                </label>
                <input
                  id={`${id}-from`}
                  type="date"
                  value={listFrom}
                  onChange={(e) => setParam({ from: e.target.value }, true)}
                  className="h-10 rounded-[2px] border border-line-strong bg-white px-2"
                />
                <span aria-hidden="true">–</span>
                <label htmlFor={`${id}-to`} className="sr-only">
                  迄日
                </label>
                <input
                  id={`${id}-to`}
                  type="date"
                  value={listTo}
                  min={listFrom}
                  onChange={(e) => setParam({ to: e.target.value }, true)}
                  className="h-10 rounded-[2px] border border-line-strong bg-white px-2"
                />
              </div>
            </fieldset>
          )}
          <div>
            <label htmlFor={`${id}-service`} className="font-medium">
              服務
            </label>
            <select
              id={`${id}-service`}
              value={serviceId}
              onChange={(e) => setParam({ serviceId: e.target.value }, true)}
              className="mt-1.5 block h-10 rounded-[2px] border border-line-strong bg-white px-2"
            >
              <option value="">全部服務</option>
              {(services.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <QueryState
        query={slots}
        isEmpty={(data) => view === 'list' && data.length === 0}
        filtered={Boolean(serviceId)}
        onClearFilters={() => setParam({ serviceId: '' })}
        emptyTitle="這段期間沒有時段"
        emptyDescription={<p>新增時段後，民眾才能在官網選擇日期與時間。</p>}
        emptyAction={
          <Link to="/admin/slots/new" className="btn btn-primary btn-sm">
            新增時段
          </Link>
        }
        loadingLabel="正在載入時段…"
      >
        {(data) =>
          view === 'calendar' ? (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
              <SlotCalendar
                month={month}
                today={today}
                slots={data}
                selectedDay={selectedDay}
                onMonthChange={(next) => setParam({ month: next === monthOf(today) ? '' : next, day: '' })}
                onSelectDay={(day) => setParam({ day: day === selectedDay ? '' : day, month: monthOf(day) === monthOf(today) ? '' : monthOf(day) }, true)}
              />
              {/* 寬螢幕時面板高度跟日曆對齊，清單在面板內捲動，不撐高整列 */}
              <section aria-live="polite" aria-label="當天時段" className="relative border border-line">
                <div className="p-4 xl:absolute xl:inset-0 xl:flex xl:flex-col">
                  {selectedDay ? (
                    <DaySlots day={selectedDay} slots={groupSlotsByDate(data).get(selectedDay) ?? []} today={today} serviceName={serviceName} />
                  ) : (
                    <p className="text-ink-soft">點選日期查看當天的時段與名額使用情形。</p>
                  )}
                </div>
              </section>
            </div>
          ) : (
            <DataTable caption="時段列表" columns={columns} rows={data} getRowKey={(slot) => slot.id} actions={editLink} />
          )
        }
      </QueryState>
    </>
  )
}

function DaySlots({ day, slots, today, serviceName }: { day: string; slots: AdminSlot[]; today: string; serviceName?: string }) {
  return (
    <div className="xl:flex xl:min-h-0 xl:flex-1 xl:flex-col">
      <h2 className="font-sans text-lg font-medium tracking-[0.04em]">{formatDate(day)}</h2>
      {serviceName && <p className="text-sm text-ink-muted">只顯示接受「{serviceName}」的時段</p>}
      {slots.length === 0 ? (
        <p className="mt-3 text-ink-soft">這一天沒有時段。</p>
      ) : (
        <ul className="mt-3 max-h-[32rem] divide-y divide-line overflow-y-auto overscroll-contain border-y border-line pr-2 xl:max-h-none xl:min-h-0">
          {slots.map((slot) => {
            const { start, end } = slotClock(slot)
            return (
              <li key={slot.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium tabular-nums">
                    {start}–{end}
                  </span>
                  <SlotOpenBadge isOpen={slot.isOpen} />
                </div>
                <p className="mt-1 text-[0.9375rem]">
                  已預約／名額：<SlotUsage slot={slot} />
                </p>
                <p className="text-[0.9375rem] text-ink-soft">
                  <SlotServices slot={slot} />
                </p>
                {slot.internalNote && <p className="text-[0.9375rem] text-ink-muted">說明：{slot.internalNote}</p>}
                <Link to={`/admin/slots/${slot.id}`} className="btn btn-outline btn-sm mt-2">
                  編輯<span className="sr-only">時段 {start}–{end}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {day >= today && (
        <Link to={`/admin/slots/new?date=${day}`} className="btn btn-primary btn-sm mt-4 self-start">
          <Plus size={16} aria-hidden="true" />
          在這天新增時段
        </Link>
      )}
    </div>
  )
}
