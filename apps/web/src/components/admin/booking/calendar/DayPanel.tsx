import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { bookingKeys } from '../../../../hooks/admin/booking/keys'
import { useBookingServices } from '../../../../hooks/admin/booking/useBookingServices'
import { useInternalScheduleList } from '../../../../hooks/admin/booking/useInternalSchedules'
import { usePatchSlot, useSlot, useSlotList } from '../../../../hooks/admin/booking/useSlots'
import type { AdminSlot, AdminSlotDetail, InternalSchedule } from '../../../../hooks/admin/booking/types'
import LoadingState from '../../ui/LoadingState'
import { bookingErrorMessage } from '../bookingErrors'
import { CapacityStepper } from './CapacityStepper'
import { TONE_TEXT, daySummary, formatMonthDay, formatShortDay, remainLabel, slotTone } from './daySummary'
import type { DayPanelProps, PanelHost } from './types'

/*
 * 這一天的時段清單（行事曆右側面板的預設內容）：
 * - 摘要、內部行程、每段時段（點開看名額、服務、備註、預約人），右邊開關直接開放／關閉；
 * - 開關與名額直接送出修改（帶最新的版本號），提示訊息附「復原」；
 * - 同一段的修改送出中時不接受下一次操作，避免版本衝突；
 * - 下方的新增、複製、整天開關都切換到其他面板或一次修改多段。
 */

/** 名額停止點擊多久後才送出（連按 ＋ 只送一次） */
export const CAPACITY_COMMIT_DELAY = 600
const MAX_CAPACITY = 99
/** 新出現或剛修改的時段淡黃底色維持多久 */
const FLASH_MS = 1600

type SlotChange = { isOpen?: boolean; capacity?: number }
type SendResult = { ok: true; slot: AdminSlotDetail } | { ok: false; error: unknown }
type UndoItem = { id: string; version: number; change: SlotChange }
type MenuName = 'add' | 'more'

const range = (slot: Pick<AdminSlot, 'startTime' | 'endTime'>) => `${slot.startTime}–${slot.endTime}`

/** 列表資料加上剛送出成功的結果（版本較新時）與送出中的值 */
function mergeSlot(raw: AdminSlot, saved: AdminSlotDetail | undefined, pending: SlotChange | undefined): AdminSlot {
  let slot = raw
  if (saved && saved.version > raw.version) {
    slot = {
      ...raw,
      isOpen: saved.isOpen,
      capacity: saved.capacity,
      remaining: saved.remaining,
      activeCount: saved.activeCount,
      internalNote: saved.internalNote,
      services: saved.services,
      version: saved.version,
    }
  }
  if (pending) {
    const capacity = pending.capacity ?? slot.capacity
    slot = { ...slot, ...pending, remaining: Math.max(0, capacity - slot.activeCount) }
  }
  return slot
}

/** 整天的行程排在前面，其餘依開始時間 */
function bySchedule(a: InternalSchedule, b: InternalSchedule): number {
  return (a.allDay ? '' : (a.startTime ?? '')).localeCompare(b.allDay ? '' : (b.startTime ?? ''))
}

export function DayPanel(props: DayPanelProps) {
  // 換日期時重新開始（展開的時段、選單、提示底色都歸零）
  return <DayPanelContent key={props.state.date} {...props} />
}

function DayPanelContent({ host, state, today, serviceId }: DayPanelProps) {
  const date = state.date
  const past = date < today
  const queryClient = useQueryClient()
  const list = useSlotList({ from: date, to: date })
  const schedules = useInternalScheduleList({ from: date, to: date })
  const services = useBookingServices()
  const { mutateAsync: patchSlot } = usePatchSlot()

  const hostRef = useRef(host)
  useEffect(() => {
    hostRef.current = host
  })

  const [expanded, setExpanded] = useState<string | null>(null)
  const [menu, setMenu] = useState<MenuName | null>(null)
  /** 送出中的修改（畫面先顯示新值，開關與名額暫停操作） */
  const [pending, setPending] = useState<Record<string, SlotChange>>({})
  /** 修改成功後伺服器回傳的時段；列表重新取得前以它為準（版本號也從這裡來） */
  const [saved, setSaved] = useState<Record<string, AdminSlotDetail>>({})
  const [flash, setFlash] = useState<ReadonlySet<string>>(() => new Set())
  const [seen, setSeen] = useState<{ data: AdminSlot[]; ids: ReadonlySet<string> } | null>(null)

  // 列表重新取得後新出現的時段短暫加上底色（第一次載入不算）
  if (list.data && seen?.data !== list.data) {
    const ids = new Set(list.data.map((slot) => slot.id))
    if (seen) {
      const added = [...ids].filter((id) => !seen.ids.has(id))
      if (added.length) setFlash((current) => new Set([...current, ...added]))
    }
    setSeen({ data: list.data, ids })
  }

  useEffect(() => {
    if (flash.size === 0) return
    const timer = window.setTimeout(() => setFlash(new Set()), FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [flash])

  const allSlots = (list.data ?? [])
    .filter((slot) => slot.date === date)
    .map((slot) => mergeSlot(slot, saved[slot.id], pending[slot.id]))
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
  const shown = serviceId ? allSlots.filter((slot) => slot.services.some((s) => s.id === serviceId)) : allSlots
  const daySchedules = (schedules.data ?? []).filter((s) => s.date === date).sort(bySchedule)
  const serviceName = serviceId
    ? (allSlots.flatMap((slot) => slot.services).find((s) => s.id === serviceId)?.name ??
      services.data?.find((s) => s.id === serviceId)?.name)
    : undefined
  const summary = daySummary(shown)
  const anyOpen = shown.some((slot) => slot.isOpen)

  // 非同步的動作（計時器、復原）一律讀這裡的最新值，不用畫面當時的舊版本
  const latestRef = useRef(new Map<string, AdminSlot>())
  const pendingRef = useRef(new Set<string>())
  useEffect(() => {
    latestRef.current = new Map(allSlots.map((slot) => [slot.id, slot]))
  })

  async function send(id: string, expectedVersion: number, change: SlotChange): Promise<SendResult> {
    pendingRef.current.add(id)
    setPending((current) => ({ ...current, [id]: change }))
    try {
      const slot = await patchSlot({ id, payload: { expectedVersion, ...change } })
      latestRef.current.set(id, slot)
      setSaved((current) => ({ ...current, [id]: slot }))
      setFlash((current) => new Set([...current, id]))
      return { ok: true, slot }
    } catch (error) {
      // 版本衝突等錯誤：重新取得，讓畫面回到伺服器上的狀態
      void queryClient.invalidateQueries({ queryKey: bookingKeys.slots })
      return { ok: false, error }
    } finally {
      pendingRef.current.delete(id)
      setPending((current) => {
        const rest = { ...current }
        delete rest[id]
        return rest
      })
    }
  }

  /** 復原：用每段修改後的新版本號改回去；失敗時 reject，由提示列顯示原因 */
  async function undo(items: UndoItem[]) {
    const results = await Promise.all(items.map((item) => send(item.id, item.version, item.change)))
    const failed = results.find((r) => !r.ok)
    if (failed && !failed.ok) throw failed.error
  }

  async function toggleOpen(id: string, next: boolean) {
    const slot = latestRef.current.get(id)
    if (!slot || pendingRef.current.has(id) || slot.isOpen === next) return
    const result = await send(id, slot.version, { isOpen: next })
    if (!result.ok) {
      hostRef.current.notify(bookingErrorMessage(result.error))
      return
    }
    const label = `${formatShortDay(date)} ${range(slot)}`
    const kept = slot.activeCount > 0 ? `（${slot.activeCount} 筆預約保留）` : ''
    hostRef.current.notify(next ? `已開放 ${label}` : `已關閉 ${label}${kept}`, {
      undo: () => undo([{ id, version: result.slot.version, change: { isOpen: slot.isOpen } }]),
    })
  }

  /** 名額：送出中回傳 'busy'（呼叫端稍後再試），其餘回傳 'done' */
  function commitCapacity(id: string, value: number): 'busy' | 'done' {
    const slot = latestRef.current.get(id)
    if (!slot) return 'done'
    if (pendingRef.current.has(id)) return 'busy'
    const next = Math.min(MAX_CAPACITY, Math.max(Math.max(1, slot.activeCount), value))
    if (next === slot.capacity) return 'done'
    void send(id, slot.version, { capacity: next }).then((result) => {
      if (!result.ok) {
        hostRef.current.notify(bookingErrorMessage(result.error))
        return
      }
      hostRef.current.notify(`${formatShortDay(date)} ${range(slot)} 名額改為 ${next}`, {
        undo: () => undo([{ id, version: result.slot.version, change: { capacity: slot.capacity } }]),
      })
    })
    return 'done'
  }

  async function setAllOpen(open: boolean) {
    closeMenu(true)
    const targets = shown
      .map((slot) => latestRef.current.get(slot.id))
      .filter((slot): slot is AdminSlot => Boolean(slot && slot.isOpen !== open && !pendingRef.current.has(slot.id)))
    if (targets.length === 0) return
    const results = await Promise.all(targets.map((slot) => send(slot.id, slot.version, { isOpen: open })))
    const done: UndoItem[] = []
    let kept = 0
    let firstError: unknown = null
    results.forEach((result, i) => {
      if (result.ok) {
        done.push({ id: result.slot.id, version: result.slot.version, change: { isOpen: !open } })
        kept += targets[i].activeCount
      } else if (firstError === null) {
        firstError = result.error
      }
    })
    if (done.length === 0) {
      hostRef.current.notify(bookingErrorMessage(firstError))
      return
    }
    const day = formatShortDay(date)
    const verb = open ? '已開放' : '已關閉'
    const message =
      done.length < targets.length
        ? `${verb} ${day} ${done.length} 個時段，${targets.length - done.length} 個沒有變更`
        : `${verb} ${day} 全部時段${!open && kept > 0 ? `（${kept} 筆預約保留）` : ''}`
    hostRef.current.notify(message, { undo: () => undo(done) })
  }

  /* ---------- 選單（新增 ▾、⋯）：畫在按鈕列下方，不浮動 ---------- */
  const menuId = useId()
  const actionsRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const moreButtonRef = useRef<HTMLButtonElement>(null)

  function closeMenu(restoreFocus: boolean) {
    if (restoreFocus) (menu === 'more' ? moreButtonRef : addButtonRef).current?.focus()
    setMenu(null)
  }

  // 打開選單後聚焦第一項；點選單以外的地方關閉
  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
    function onPointerDown(event: PointerEvent) {
      if (!actionsRef.current?.contains(event.target as Node)) setMenu(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [menu])

  function onActionsKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!menu) return
    if (event.key === 'Escape') {
      // 只關選單，不讓工作區把整個面板關掉
      event.stopPropagation()
      closeMenu(true)
      return
    }
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    if (index === -1) return
    let next = -1
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    if (next === -1) return
    event.preventDefault()
    items[next]?.focus()
  }

  function onActionsBlur(event: FocusEvent<HTMLDivElement>) {
    // 用 Tab 離開按鈕列與選單時關閉選單
    if (menu && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenu(null)
  }

  function go(next: Parameters<PanelHost['open']>[0]) {
    setMenu(null)
    host.open(next)
  }

  function menuButton(name: MenuName, primary: boolean) {
    const open = menu === name
    const isAdd = name === 'add'
    return (
      <button
        ref={isAdd ? addButtonRef : moreButtonRef}
        type="button"
        onClick={() => setMenu(open ? null : name)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={isAdd ? undefined : '更多操作'}
        className={`btn btn-sm ${primary ? 'btn-primary' : 'btn-outline'} ${open ? 'shadow-[inset_0_0_0_1px_currentColor]' : ''}`}
      >
        {isAdd ? (
          <>
            新增 <span aria-hidden="true">{open ? '▴' : '▾'}</span>
          </>
        ) : (
          <span aria-hidden="true">⋯</span>
        )}
      </button>
    )
  }

  const copyButton = (
    <button type="button" onClick={() => go({ mode: 'copy', date })} className="btn btn-outline btn-sm">
      複製這一天
    </button>
  )

  let actions: ReactNode = null
  if (!past && shown.length > 0) {
    actions = (
      <>
        {menuButton('add', true)}
        {copyButton}
        {menuButton('more', false)}
      </>
    )
  } else if (!past) {
    actions = (
      <>
        <button type="button" onClick={() => go({ mode: 'batch', date })} className="btn btn-primary btn-sm">
          快速排一天
        </button>
        {menuButton('add', false)}
        {allSlots.length > 0 && copyButton}
      </>
    )
  } else if (allSlots.length > 0) {
    actions = copyButton
  }

  const menuItem = 'px-3.5 py-2 text-left text-[0.9375rem] hover:bg-paper-2 focus-visible:bg-paper-2 focus-visible:outline-none'

  return (
    <div className="flex flex-col">
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 tabIndex={-1} className="text-xl leading-snug font-medium focus:outline-none">
          {formatMonthDay(date)}
          {date === today && <span className="ml-2.5 align-[2px] text-sm font-normal text-ink-muted">今天</span>}
        </h2>
        <button
          type="button"
          onClick={() => host.close()}
          aria-label="關閉編輯區"
          className="flex size-9 shrink-0 items-center justify-center text-[1.375rem] text-ink-muted hover:text-ink lg:hidden"
        >
          ×
        </button>
      </div>

      {list.data === undefined ? (
        list.error ? (
          <div role="alert" className="mt-3 flex flex-col items-start gap-2 text-ink-soft">
            <p>時段載入失敗：{bookingErrorMessage(list.error)}</p>
            <button type="button" onClick={() => void list.refetch()} className="btn btn-outline btn-sm">
              重新載入
            </button>
          </div>
        ) : (
          <LoadingState label="載入中" className="min-h-24" />
        )
      ) : (
        <>
          <p className="mt-0.5 mb-3 text-[0.9375rem] text-ink-soft">
            {summary ? `${summary.count} 個時段，${summary.tone === 'closed' ? '全部關閉' : remainLabel(summary.tone, summary.remaining)}` : '沒有時段'}
          </p>
          {serviceId && serviceName && <p className="-mt-2 mb-2.5 text-sm text-ink-muted">只顯示「{serviceName}」</p>}

          {daySchedules.length > 0 && (
            <ul className="mb-2.5 flex flex-col gap-1">
              {daySchedules.map((schedule) => {
                const when = schedule.allDay ? '整天' : `${schedule.startTime ?? ''}–${schedule.endTime ?? ''}`
                return (
                  <li key={schedule.id}>
                    <button
                      type="button"
                      onClick={() => go({ mode: 'schedule', date, scheduleId: schedule.id })}
                      aria-label={`內部行程：${schedule.title} ${when}`}
                      className="flex w-full flex-wrap items-baseline gap-x-2 rounded-[2px] bg-[#e9eef4] px-2.5 py-1.5 text-left text-[0.9375rem] text-[#3f5266] hover:bg-[#dfe6ee]"
                    >
                      <span>{schedule.title}</span>
                      <span className="ml-auto text-[0.8125rem] tabular-nums">{when}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          {shown.length > 0 && (
            <>
              <div aria-hidden="true" className="flex justify-between pr-1.5 pb-1 pl-2 text-[0.8125rem] text-ink-muted">
                <span>時段</span>
                <span>開放</span>
              </div>
              <ul className="border-t border-line">
                {shown.map((slot) => (
                  <SlotRow
                    key={slot.id}
                    slot={slot}
                    expanded={expanded === slot.id}
                    busy={slot.id in pending}
                    flash={flash.has(slot.id)}
                    onToggleRow={() => setExpanded((current) => (current === slot.id ? null : slot.id))}
                    onToggleOpen={(next) => void toggleOpen(slot.id, next)}
                    onCapacity={commitCapacity}
                    onEdit={() => go({ mode: 'slot', date, slotId: slot.id })}
                  />
                ))}
              </ul>
            </>
          )}

          {actions && (
            <div ref={actionsRef} onKeyDown={onActionsKeyDown} onBlur={onActionsBlur} className="mt-4">
              <div className="flex flex-wrap gap-2">{actions}</div>
              {menu === 'add' && (
                <div
                  ref={menuRef}
                  id={menuId}
                  role="menu"
                  aria-label="新增"
                  className="mt-2 flex flex-col border border-line-strong bg-white py-1 shadow-[0_6px_18px_rgb(0_0_0/0.1)]"
                >
                  <button type="button" role="menuitem" onClick={() => go({ mode: 'new', date })} className={menuItem}>
                    一個時段
                  </button>
                  <button type="button" role="menuitem" onClick={() => go({ mode: 'batch', date })} className={menuItem}>
                    快速排一天
                  </button>
                  <button type="button" role="menuitem" onClick={() => go({ mode: 'schedule', date })} className={menuItem}>
                    內部行程
                  </button>
                </div>
              )}
              {menu === 'more' && (
                <div
                  ref={menuRef}
                  id={menuId}
                  role="menu"
                  aria-label="更多操作"
                  className="mt-2 flex flex-col border border-line-strong bg-white py-1 shadow-[0_6px_18px_rgb(0_0_0/0.1)]"
                >
                  <button type="button" role="menuitem" onClick={() => void setAllOpen(!anyOpen)} className={menuItem}>
                    {anyOpen ? '關閉這天全部時段' : '開放這天全部時段'}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/* ---------- 一段時段 ---------- */

interface SlotRowProps {
  slot: AdminSlot
  expanded: boolean
  /** 這段的修改送出中：開關暫停操作 */
  busy: boolean
  flash: boolean
  onToggleRow(): void
  onToggleOpen(next: boolean): void
  onCapacity(id: string, value: number): 'busy' | 'done'
  onEdit(): void
}

function SlotRow({ slot, expanded, busy, flash, onToggleRow, onToggleOpen, onCapacity, onEdit }: SlotRowProps) {
  const detailsId = useId()
  const tone = slotTone(slot)
  const label = range(slot)
  const background = flash ? 'bg-[#f7f0de]' : expanded ? 'bg-[#fdfbf8]' : ''

  return (
    <li className={`border-b border-line transition-colors duration-700 ${background}`}>
      <div className="flex items-center gap-1.5 pr-1.5">
        <button
          type="button"
          onClick={onToggleRow}
          aria-expanded={expanded}
          aria-controls={expanded ? detailsId : undefined}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3.5 py-2 pr-1.5 pl-2 text-left hover:bg-paper"
        >
          <span className={`text-[1.03rem] font-medium tabular-nums ${tone === 'closed' ? 'text-ink-muted line-through' : ''}`}>{label}</span>{' '}
          <span className={`text-[0.9rem] ${TONE_TEXT[tone]}`}>{remainLabel(tone, slot.remaining)}</span>
          <ChevronRight size={16} aria-hidden="true" className={`ml-auto shrink-0 text-line-strong transition-transform ${expanded ? 'rotate-90' : ''}`} />
        </button>
        <input
          type="checkbox"
          role="switch"
          checked={slot.isOpen}
          onChange={(event) => {
            if (!busy) onToggleOpen(event.target.checked)
          }}
          aria-label={`${label} 開放預約`}
          aria-disabled={busy || undefined}
          className="relative h-6 w-[42px] shrink-0 cursor-pointer appearance-none rounded-full bg-[#bdb3a6] transition-colors after:absolute after:top-[3px] after:left-[3px] after:size-[18px] after:rounded-full after:bg-white after:shadow-[0_1px_2px_rgb(0_0_0/0.2)] after:transition-transform after:content-[''] checked:bg-[#4f8a5b] checked:after:translate-x-[18px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vermilion aria-disabled:cursor-progress aria-disabled:opacity-70"
        />
      </div>
      {slot.internalNote && !expanded && (
        <p className="-mt-2 mb-2 truncate pr-2 pl-2 text-[0.8125rem] text-ink-muted">{slot.internalNote}</p>
      )}
      {expanded && (
        <div id={detailsId} className="pr-3 pb-3 pl-2">
          <QuickCapacity slot={slot} onCommit={onCapacity} />
          <p className="mt-1.5 text-sm text-ink-muted">{slot.services.map((s) => s.name).join('、')}</p>
          {slot.internalNote && <p className="mt-1.5 text-sm whitespace-pre-line text-ink-muted">{slot.internalNote}</p>}
          {slot.activeCount > 0 && <Bookers id={slot.id} />}
          <div className="mt-2">
            <button type="button" onClick={onEdit} className="btn btn-outline btn-sm">
              編輯
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

/** 名額 − n ＋：停止點擊一下子或離開欄位後才送出 */
function QuickCapacity({ slot, onCommit }: { slot: AdminSlot; onCommit: SlotRowProps['onCapacity'] }) {
  const inputId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const queued = useRef<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const commitRef = useRef(onCommit)
  const slotId = slot.id

  function flush() {
    window.clearTimeout(timer.current)
    timer.current = undefined
    const value = queued.current
    if (value === null) return
    const n = Number(value)
    if (value.trim() === '' || !Number.isFinite(n)) return
    if (commitRef.current(slotId, Math.round(n)) === 'busy') {
      timer.current = window.setTimeout(flush, 300)
      return
    }
    queued.current = null
    setDraft(null)
  }

  const flushRef = useRef(flush)
  useEffect(() => {
    commitRef.current = onCommit
    flushRef.current = flush
  })
  // 收合或離開面板時，還沒送出的名額照樣送出
  useEffect(() => {
    const latest = flushRef
    return () => latest.current()
  }, [])

  function onChange(value: string) {
    setDraft(value)
    queued.current = value
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, CAPACITY_COMMIT_DELAY)
  }

  function onBlur(event: FocusEvent<HTMLSpanElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return
    const value = queued.current
    if (value !== null && (value.trim() === '' || !Number.isFinite(Number(value)))) {
      // 沒填或不是數字：回到目前的名額
      window.clearTimeout(timer.current)
      queued.current = null
      setDraft(null)
      return
    }
    flush()
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-[0.9375rem]">
      <label htmlFor={inputId}>名額</label>
      <span onBlur={onBlur}>
        <CapacityStepper
          id={inputId}
          value={draft ?? String(slot.capacity)}
          onChange={onChange}
          min={Math.max(1, slot.activeCount)}
          max={MAX_CAPACITY}
          label={`${range(slot)} 名額`}
        />
      </span>
      <span className="text-ink-muted">已預約 {slot.activeCount}</span>
    </div>
  )
}

/** 目前有效預約的姓名（點開時才取得時段詳細） */
function Bookers({ id }: { id: string }) {
  const detail = useSlot(id)
  const names = detail.data?.activeAppointments.map((a) => a.participantName) ?? []
  if (names.length === 0) return null
  return <p className="mt-1.5 text-sm text-ink-muted">預約：{names.join('、')}</p>
}
