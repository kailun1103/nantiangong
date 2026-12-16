import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useBlocker } from 'react-router'
import { Plus } from 'lucide-react'
import { LOGIN_PATH } from '../../../../lib/auth'
import { isNotFound } from '../../../../lib/api/errors'
import { taipeiParts } from '../../../../lib/date'
import { useBookingServices } from '../../../../hooks/admin/booking/useBookingServices'
import { useInternalScheduleList } from '../../../../hooks/admin/booking/useInternalSchedules'
import { useSlot, useSlotList } from '../../../../hooks/admin/booking/useSlots'
import type { AdminSlot } from '../../../../hooks/admin/booking/types'
import AdminPageHeader from '../../ui/AdminPageHeader'
import ConfirmDialog from '../../ui/ConfirmDialog'
import LoadingState from '../../ui/LoadingState'
import QueryState from '../../ui/QueryState'
import { useUnsavedChangesFlag } from '../../ui/useUnsavedChangesPrompt'
import { bookingErrorMessage } from '../bookingErrors'
import { monthOf } from '../slotUtils'
import { BatchPanel } from './BatchPanel'
import { CopyDayPanel } from './CopyDayPanel'
import { DayPanel } from './DayPanel'
import { ListView } from './ListView'
import { MonthView } from './MonthView'
import { PanelFrame } from './PanelFrame'
import { QuickAddMenu } from './QuickAddMenu'
import { SchedulePanel } from './SchedulePanel'
import { SlotEditorPanel } from './SlotEditorPanel'
import { suggestTimes } from './time'
import { TimeGridView } from './TimeGridView'
import type { CalendarCommonProps, CalendarPreview, CalendarView, PanelHost, PanelState, QuickAddKind, QuickAddRequest } from './types'
import { WorkspaceToasts } from './WorkspaceToasts'
import { WorkspaceToolbar } from './WorkspaceToolbar'
import { useWorkspaceToasts } from './useWorkspaceToasts'
import {
  COPY_MAX_TARGETS,
  ensureVisible,
  isWorkspaceNavigation,
  panelIdentity,
  shiftCursor,
  useWorkspaceUrl,
  visibleRange,
  weekDays,
  type WorkspacePatch,
} from './useWorkspaceUrl'

/*
 * 時段設定的行事曆工作區：左邊日曆（月／週／日／列表），右邊（窄螢幕在下方）編輯區。
 * 狀態都在網址上（見 useWorkspaceUrl）；面板透過 PanelHost 切換面板、顯示提示與回報未儲存的修改。
 * 有未儲存的修改時，切換面板、按上一頁或離開這頁都會先詢問。
 */

const DESKTOP_QUERY = '(min-width: 1024px)'
const NARROW_QUERY = '(max-width: 699px)'
const PAST_MESSAGE = '過去的日期不能新增時段'

function subscribeMedia(query: string) {
  return (onChange: () => void) => {
    const list = window.matchMedia(query)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }
}
const subscribeDesktop = subscribeMedia(DESKTOP_QUERY)
const subscribeNarrow = subscribeMedia(NARROW_QUERY)

/** 伺服器端渲染時當作窄螢幕、沒有預設面板；瀏覽器接手後再依實際寬度顯示（桌面的面板欄位一直保留，不會跳動） */
function useMedia(query: string, subscribe: (onChange: () => void) => () => void): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** 台北的今天與現在幾分（每分鐘更新） */
function useTaipeiNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const { date, hour, minute } = taipeiParts(now)
  return { today: date, nowMinutes: hour * 60 + minute }
}

const toRange = (slot: Pick<AdminSlot, 'startTime' | 'endTime'>) => ({ startTime: slot.startTime, endTime: slot.endTime })

/** 面板所屬的日期（日曆上標示選取）；複製模式另外標示 */
function selectedDateOf(panel: PanelState): string | null {
  if (panel.mode === 'none' || panel.mode === 'copy') return null
  return panel.date || null
}

export function Workspace() {
  const { today, nowMinutes } = useTaipeiNow()
  const desktop = useMedia(DESKTOP_QUERY, subscribeDesktop)
  const narrow = useMedia(NARROW_QUERY, subscribeNarrow)
  const url = useWorkspaceUrl(today, narrow)
  const { view, cursor, serviceId } = url
  const toasts = useWorkspaceToasts()
  const { notify } = toasts
  const services = useBookingServices()

  // 桌面沒有指定面板時顯示今天的時段
  const panel: PanelState = url.panel.mode === 'none' && desktop ? { mode: 'day', date: today } : url.panel
  const identity = panelIdentity(panel)

  const [preview, setPreview] = useState<CalendarPreview | null>(null)
  const [targets, setTargets] = useState<string[]>([])
  // 複製完成的結果畫面：上方「在日曆上點選…」的說明收起
  const [copyResultShown, setCopyResultShown] = useState(false)
  const [dirty, setDirtyState] = useState(false)
  const dirtyRef = useRef(false)
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null)

  // 面板換成別的內容：清除預覽與未儲存標記；進入複製時從沒有選日期開始
  const [seenIdentity, setSeenIdentity] = useState(identity)
  if (seenIdentity !== identity) {
    setSeenIdentity(identity)
    setPreview(null)
    setDirtyState(false)
    if (panel.mode === 'copy') setTargets([])
  }

  /* ---------- 資料：目前畫面的時段與內部行程 ---------- */
  const range = visibleRange(view, cursor)

  // 快速新增選單（日曆上點兩下、觸控長按）；換檢視、換月或換週時關閉
  const [quickAdd, setQuickAdd] = useState<QuickAddRequest | null>(null)
  const rangeKey = `${view} ${range.from} ${range.to}`
  const [quickAddRange, setQuickAddRange] = useState(rangeKey)
  if (quickAddRange !== rangeKey) {
    setQuickAddRange(rangeKey)
    setQuickAdd(null)
  }

  const slotsQuery = useSlotList(range)
  const schedulesQuery = useInternalScheduleList(range)
  const allSlots = useMemo(() => slotsQuery.data ?? [], [slotsQuery.data])
  const slots = useMemo(() => (serviceId ? allSlots.filter((s) => s.services.some((x) => x.id === serviceId)) : allSlots), [allSlots, serviceId])
  const schedules = useMemo(() => schedulesQuery.data ?? [], [schedulesQuery.data])

  // 舊網址 /admin/slots/:id 只有時段 id：先取得時段，知道日期後再顯示
  const resolvingSlotId = url.panel.mode === 'slot' && !url.panel.date ? url.panel.slotId : ''
  const slotLookup = useSlot(resolvingSlotId, { enabled: Boolean(resolvingSlotId) })

  /* ---------- 給事件處理用的最新狀態（面板與日曆的回呼都讀這裡） ---------- */
  const latest = useRef({ view, cursor, panel, urlPanel: url.panel, desktop, today, allSlots, preview, targets, update: url.update, notify })
  useLayoutEffect(() => {
    latest.current = { view, cursor, panel, urlPanel: url.panel, desktop, today, allSlots, preview, targets, update: url.update, notify }
  })

  const actions = useMemo(() => {
    const current = () => latest.current

    /** 有未儲存的修改時先詢問；確定放棄才執行 */
    function guard(action: () => void) {
      if (!dirtyRef.current) {
        action()
        return
      }
      setPendingAction(() => action)
    }

    /** 切換面板；需要時移動日曆讓面板的日期看得到 */
    function go(next: PanelState, extra: WorkspacePatch = {}) {
      const s = current()
      let nextView = extra.view ?? s.view
      if (next.mode === 'copy' && (nextView === 'day' || nextView === 'list')) nextView = 'month'
      const date = next.mode === 'none' ? '' : next.date
      const cursor = date ? ensureVisible(nextView, extra.cursor ?? s.cursor, date) : (extra.cursor ?? s.cursor)
      if (panelIdentity(next) !== panelIdentity(s.panel)) dirtyRef.current = false
      s.update({ ...extra, panel: next, cursor, ...(nextView !== s.view ? { view: nextView } : {}) })
    }

    function dayOf(panel: PanelState): string {
      return panel.mode !== 'none' && panel.date ? panel.date : current().today
    }

    /** 回到這天的時段清單（桌面）或收起面板（窄螢幕） */
    function close() {
      const s = current()
      guard(() => go(s.desktop ? { mode: 'day', date: dayOf(s.panel) } : { mode: 'none' }))
    }

    function backToDay() {
      const s = current()
      guard(() => go({ mode: 'day', date: dayOf(s.panel) }))
    }

    function toggleTarget(date: string) {
      const s = current()
      if (s.panel.mode !== 'copy') return
      if (date === s.panel.date) return s.notify('這天是來源')
      if (date < s.today) return s.notify('不能貼到過去的日期')
      if (s.targets.includes(date)) {
        setTargets(s.targets.filter((d) => d !== date))
        return
      }
      if (s.targets.length >= COPY_MAX_TARGETS) return s.notify(`一次最多 ${COPY_MAX_TARGETS} 天`)
      setTargets([...s.targets, date].sort())
    }

    /** 新增時段的建議時間：接在這天最後一段後面，長度跟前一段一樣 */
    function newSlotAt(date: string, startTime?: string, ignoreSlotId?: string): PanelState {
      const daySlots = current()
        .allSlots.filter((s) => s.date === date && s.id !== ignoreSlotId)
        .sort((a, b) => a.startTime.localeCompare(b.startTime))
      const start = startTime ?? daySlots.at(-1)?.endTime ?? '09:00'
      return { mode: 'new', date, ...suggestTimes(daySlots.map(toRange), start) }
    }

    function addSlot(date: string) {
      if (date < current().today) return current().notify(PAST_MESSAGE)
      guard(() => go(newSlotAt(date)))
    }

    function pickDay(date: string) {
      const s = current()
      const { panel } = s
      if (panel.mode === 'copy') return toggleTarget(date)
      // 新增中的表單：點日曆只改日期（時間沿用表單目前的時間），其他欄位保留
      if (panel.mode === 'new') {
        if (date < s.today) return s.notify(PAST_MESSAGE)
        const times = s.preview?.kind === 'slot' ? { startTime: s.preview.startTime, endTime: s.preview.endTime } : { startTime: panel.startTime, endTime: panel.endTime }
        return go({ mode: 'new', date, ...times })
      }
      if (panel.mode === 'batch') {
        if (date < s.today) return s.notify(PAST_MESSAGE)
        return go({ mode: 'batch', date })
      }
      if (panel.mode === 'schedule' && !panel.scheduleId) return go({ mode: 'schedule', date })
      if (panel.mode === 'day' && panel.date === date && s.urlPanel.mode !== 'none') return
      guard(() => go({ mode: 'day', date }))
    }

    /**
     * 打開時段。月、週、日檢視在複製模式下自己把點時段當成選日期，不會呼叫這裡；
     * 會在複製模式呼叫的只有列表的「編輯」，這時結束複製、打開時段（與草稿相同）。
     */
    function openSlot(slotId: string, date: string) {
      const { panel } = current()
      if (panel.mode === 'slot' && panel.slotId === slotId) return
      guard(() => go({ mode: 'slot', date, slotId }))
    }

    function openSchedule(scheduleId: string, date: string) {
      const { panel } = current()
      if (panel.mode === 'copy') return toggleTarget(date)
      if (panel.mode === 'schedule' && panel.scheduleId === scheduleId) return
      guard(() => go({ mode: 'schedule', date, scheduleId }))
    }

    /** 週／日檢視點空白時間 */
    function timeClick(date: string, startTime: string) {
      const s = current()
      const { panel } = s
      if (panel.mode === 'copy') return toggleTarget(date)
      // 新增中的內部行程：表單改成點的日期與時間（結束時間由面板決定）
      if (panel.mode === 'schedule' && !panel.scheduleId) return go({ mode: 'schedule', date, startTime })
      if (date < s.today) return s.notify(PAST_MESSAGE)
      if (panel.mode === 'batch') return go({ mode: 'batch', date })
      const next = newSlotAt(date, startTime, panel.mode === 'slot' ? panel.slotId : undefined)
      if (panel.mode === 'new') return go(next)
      guard(() => go(next))
    }

    /** 工具列「新增時段」、列表的新增：在面板的日期（已過就今天）新增 */
    function addSlotForPanel() {
      const s = current()
      const date = selectedDateOf(s.panel)
      addSlot(date && date >= s.today ? date : s.today)
    }

    function setView(nextView: CalendarView) {
      const s = current()
      let nextCursor = s.cursor
      if (nextView === 'week' || nextView === 'day') {
        // 使用者選過的面板日期優先；否則在本月時跳到今天
        const chosen = s.urlPanel.mode !== 'none' ? s.urlPanel.date || null : null
        if (chosen) nextCursor = chosen
        else if (monthOf(s.cursor) === monthOf(s.today)) nextCursor = s.today
      }
      s.update({ view: nextView, cursor: nextCursor })
    }

    function navigate(delta: -1 | 1) {
      const s = current()
      const nextCursor = shiftCursor(s.view, s.cursor, delta, s.today)
      s.update({ cursor: nextCursor, ...(s.view === 'day' && s.panel.mode === 'day' ? { panel: { mode: 'day', date: nextCursor } } : {}) })
    }

    function goToday() {
      const s = current()
      s.update({ cursor: s.today, ...(s.view === 'day' && s.panel.mode === 'day' ? { panel: { mode: 'day', date: s.today } } : {}) })
    }

    function escape() {
      const s = current()
      const { panel } = s
      if (panel.mode === 'none') return
      if (panel.mode === 'day') {
        if (!s.desktop) go({ mode: 'none' })
        return
      }
      backToDay()
    }

    /** 切換面板；同一個面板只改日期／時間（例如表單裡改了日期）不用詢問，換成別的面板時有未儲存的修改先詢問 */
    function open(next: PanelState) {
      if (panelIdentity(next) === panelIdentity(current().panel)) go(next)
      else guard(() => go(next))
    }

    /** 日曆上點兩下（觸控：長按）：顯示快速新增選單。複製模式、確認對話框開著時不顯示；過去的日期不能新增 */
    function requestQuickAdd(request: QuickAddRequest) {
      const s = current()
      if (s.panel.mode === 'copy' || document.querySelector('dialog[open]')) return
      if (request.date < s.today) return s.notify(PAST_MESSAGE)
      setQuickAdd(request)
    }

    /** 快速新增選單選了一項：跟其他新增的入口一樣打開面板 */
    function chooseQuickAdd(kind: QuickAddKind, request: QuickAddRequest) {
      setQuickAdd(null)
      const s = current()
      const { date, startTime } = request
      if (date < s.today) return s.notify(PAST_MESSAGE)
      if (kind === 'slot') open(newSlotAt(date, startTime))
      else if (kind === 'batch') open({ mode: 'batch', date })
      // 內部行程只帶開始時間，結束時間由面板決定
      else open({ mode: 'schedule', date, ...(startTime ? { startTime } : {}) })
    }

    const host: PanelHost = {
      open,
      close,
      notify: (message, options) => current().notify(message, options),
      setDirty: (value) => {
        dirtyRef.current = value
        setDirtyState(value)
      },
      setPreview: (value) => setPreview(value),
    }

    return {
      host,
      guard,
      go,
      backToDay,
      toggleTarget,
      addSlot,
      addSlotForPanel,
      pickDay,
      openSlot,
      openSchedule,
      timeClick,
      setView,
      navigate,
      goToday,
      escape,
      requestQuickAdd,
      chooseQuickAdd,
    }
  }, [])

  /* ---------- 舊網址的時段：取得日期後顯示 ---------- */
  const lookupDate = slotLookup.data?.date
  const lookupError = slotLookup.error
  useEffect(() => {
    if (!resolvingSlotId) return
    if (lookupDate) {
      actions.go({ mode: 'slot', date: lookupDate, slotId: resolvingSlotId })
    } else if (lookupError) {
      notify(isNotFound(lookupError) ? '找不到這個時段' : bookingErrorMessage(lookupError))
      actions.go({ mode: 'none' })
    }
  }, [resolvingSlotId, lookupDate, lookupError, actions, notify])

  /* ---------- Esc：關閉面板（選單等先處理 Esc 的元件請 preventDefault） ---------- */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (document.querySelector('dialog[open]')) return
      actions.escape()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [actions])

  /* ---------- 窄螢幕：複製、快速排一天時編輯區只占下半部，把日曆捲到上半部讓人點日期 ---------- */
  const halfSheet = panel.mode === 'copy' || panel.mode === 'batch'
  const calendarRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (desktop || !halfSheet) return
    calendarRef.current?.scrollIntoView({ block: 'start' })
  }, [identity, desktop, halfSheet])

  /* ---------- 原本的焦點位置已不在（復原後、選了快速新增的項目）：移到編輯區標題（有打開時）或日曆 ---------- */
  const focusAfterUndo = useCallback(() => {
    const heading = document.querySelector<HTMLElement>('aside[aria-label="時段編輯區"]:not([inert]) h2')
    if (heading && heading.getClientRects().length > 0) {
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1
      heading.focus({ preventScroll: true })
      return
    }
    calendarRef.current?.focus({ preventScroll: true })
  }, [])

  /* ---------- 未儲存的修改：離開這頁、上一頁／下一頁、側欄連結都先詢問 ---------- */
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    if (!dirtyRef.current || nextLocation.pathname === LOGIN_PATH) return false
    if (currentLocation.pathname !== nextLocation.pathname) return true
    if (currentLocation.search === nextLocation.search) return false
    return !isWorkspaceNavigation(nextLocation.state, historyAction)
  })

  // 登出按鈕（hasUnsavedChanges）與關閉分頁、重新整理的提醒
  useUnsavedChangesFlag(dirty)

  const confirmOpen = blocker.state === 'blocked' || pendingAction !== null

  function discardChanges() {
    dirtyRef.current = false
    setDirtyState(false)
    if (blocker.state === 'blocked') {
      blocker.proceed()
      return
    }
    const action = pendingAction
    setPendingAction(null)
    action?.()
  }

  function keepEditing() {
    if (blocker.state === 'blocked') blocker.reset()
    setPendingAction(null)
  }

  /* ---------- 畫面 ---------- */
  const copy = panel.mode === 'copy' ? { sourceDate: panel.date, targets } : null
  const common: CalendarCommonProps = {
    today,
    slots,
    schedules,
    selectedDate: selectedDateOf(panel),
    selectedSlotId: panel.mode === 'slot' ? panel.slotId : null,
    selectedScheduleId: panel.mode === 'schedule' ? (panel.scheduleId ?? null) : null,
    panelMode: panel.mode,
    preview,
    copy,
    onPickDay: actions.pickDay,
    onOpenSlot: actions.openSlot,
    onOpenSchedule: actions.openSchedule,
    onQuickAdd: actions.requestQuickAdd,
  }

  /** 快速新增選單：選了一項先把焦點移到編輯區（選單即將消失），再打開面板 */
  function pickQuickAdd(kind: QuickAddKind) {
    if (!quickAdd) return
    focusAfterUndo()
    actions.chooseQuickAdd(kind, quickAdd)
  }

  /** 沒選就關閉：焦點原本在選單裡（Esc、Tab）時回到日曆 */
  function closeQuickAdd(restoreFocus: boolean) {
    setQuickAdd(null)
    if (restoreFocus) calendarRef.current?.focus({ preventScroll: true })
  }

  const calendarQuery = {
    data: slotsQuery.data,
    error: slotsQuery.error,
    // 每次快速修改後都會在背景重新取得；只有換月、換週（畫面還是上一段的資料）時才顯示「正在更新」，
    // 否則日曆上方每改一次就多一行字、整個日曆往下跳
    isFetching: slotsQuery.isFetching && slotsQuery.isPlaceholderData,
    refetch: () => slotsQuery.refetch(),
  }

  return (
    <>
      <AdminPageHeader
        title="時段設定"
        description="時段由宮方手動建立，所有服務共用同一組接待資源，時段之間不能重疊（可前後相接）。民眾只能預約「開放」且接受該服務、仍有名額的時段。"
        actions={
          <button type="button" onClick={actions.addSlotForPanel} className="btn btn-primary btn-sm">
            <Plus size={16} aria-hidden="true" />
            新增時段
          </button>
        }
      />

      <WorkspaceToolbar
        view={view}
        cursor={cursor}
        services={services.data ?? []}
        serviceId={serviceId}
        onViewChange={actions.setView}
        onNavigate={actions.navigate}
        onToday={actions.goToday}
        onServiceChange={(id) => url.update({ serviceId: id })}
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section ref={calendarRef} aria-label="時段日曆" tabIndex={-1} className="min-w-0 focus:outline-none">
          {copy && !copyResultShown && (
            <div role="status" className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border border-line bg-paper-2 px-3 py-1.5 text-[0.9375rem]">
              <span>在日曆上點選要貼上的日期，再點一次取消。已選 {copy.targets.length} 天</span>
              <button type="button" onClick={actions.backToDay} className="ml-auto min-h-[2.125rem] rounded-[2px] border border-line-strong bg-white px-3 hover:border-ink">
                結束複製
              </button>
            </div>
          )}
          <QueryState query={calendarQuery} loadingLabel="正在載入時段">
            {() => (
              <>
                {view === 'month' && <MonthView {...common} month={monthOf(cursor)} onAddSlot={actions.addSlot} />}
                {view === 'week' && <TimeGridView {...common} days={weekDays(cursor)} nowMinutes={nowMinutes} onTimeClick={actions.timeClick} />}
                {view === 'day' && <TimeGridView {...common} days={[cursor]} nowMinutes={nowMinutes} onTimeClick={actions.timeClick} />}
                {view === 'list' && (
                  <ListView slots={slots} selectedSlotId={common.selectedSlotId} onOpenSlot={actions.openSlot} onNewSlot={actions.addSlotForPanel} />
                )}
                {schedulesQuery.isError && (
                  <p role="alert" className="mt-2.5 text-[0.9375rem] text-vermilion">
                    內部行程沒有載入。
                    <button type="button" onClick={() => void schedulesQuery.refetch()} className="ml-2 text-link">
                      重新載入
                    </button>
                  </p>
                )}
                {/* 月曆自己有圖例；週、日在這裡補上 */}
                {(view === 'week' || view === 'day') && (
                  <p className="mt-2.5 flex items-center gap-1.5 text-sm text-ink-muted">
                    <span aria-hidden="true" className="inline-block size-3.5 rounded-[2px] border border-[#c3cfdc] bg-[#e9eef4]" />
                    內部行程
                  </p>
                )}
              </>
            )}
          </QueryState>
        </section>

        <PanelFrame open={panel.mode !== 'none'} panelKey={identity} half={halfSheet} desktop={desktop}>
          <PanelContent
            panel={panel}
            host={actions.host}
            today={today}
            serviceId={serviceId}
            targets={targets}
            onTargetsChange={setTargets}
            onCopyResultShown={setCopyResultShown}
          />
        </PanelFrame>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="放棄修改？"
        description="剛才的修改還沒儲存。"
        confirmLabel="放棄"
        cancelLabel="繼續編輯"
        tone="danger"
        onConfirm={discardChanges}
        onCancel={keepEditing}
      />
      <WorkspaceToasts toasts={toasts.toasts} onDismiss={toasts.dismiss} notify={notify} onFocusLost={focusAfterUndo} />
      {quickAdd && (
        <QuickAddMenu
          key={`${quickAdd.date} ${quickAdd.startTime ?? ''} ${quickAdd.x} ${quickAdd.y}`}
          request={quickAdd}
          onChoose={pickQuickAdd}
          onClose={closeQuickAdd}
        />
      )}
    </>
  )
}

interface PanelContentProps {
  panel: PanelState
  host: PanelHost
  today: string
  serviceId: string | null
  targets: string[]
  onTargetsChange(targets: string[]): void
  onCopyResultShown(shown: boolean): void
}

/** 依面板模式顯示內容；換成別的面板時重新掛載（表單從頭開始） */
function PanelContent({ panel, host, today, serviceId, targets, onTargetsChange, onCopyResultShown }: PanelContentProps) {
  const key = panelIdentity(panel)
  switch (panel.mode) {
    case 'none':
      return null
    case 'day':
      return <DayPanel key={key} host={host} state={panel} today={today} serviceId={serviceId} />
    case 'slot':
      // 舊網址只有時段 id：正在取得時段的日期
      if (!panel.date) return <LoadingState label="正在載入時段" />
      return <SlotEditorPanel key={key} host={host} state={panel} />
    case 'new':
      return <SlotEditorPanel key={key} host={host} state={panel} />
    case 'batch':
      return <BatchPanel key={key} host={host} state={panel} />
    case 'copy':
      return (
        <CopyDayPanel key={key} host={host} state={panel} targets={targets} onTargetsChange={onTargetsChange} onResultShown={onCopyResultShown} />
      )
    case 'schedule':
      return <SchedulePanel key={key} host={host} state={panel} />
  }
}
