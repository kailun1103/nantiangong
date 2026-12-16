import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { addDays, dateParts } from '../../../../lib/date'
import { isMonth, isValidTime, monthGrid, monthOf, shiftMonth } from '../slotUtils'
import type { CalendarView, PanelState } from './types'

/*
 * 時段行事曆的網址狀態（重新整理、分享連結後畫面相同）：
 *   view=month|week|day|list   顯示方式（預設月；手機窄螢幕預設日）
 *   date=YYYY-MM-DD            日曆目前所在的日期（今天時省略）
 *   serviceId=<id>             只看接受某服務的時段
 *   panel=day|slot|new|batch|copy|schedule、pday=YYYY-MM-DD   右側面板與所屬日期
 *   slot=<id>（copy 時可用逗號分隔多個）、schedule=<id>、start／end=HH:mm（新增時段；新增內部行程可只帶 start）
 * 使用者可以任意改網址，無效的值（含不存在的日期，例如 2026-02-30）一律忽略、改用預設。
 * 舊版網址的 day=（選取的日期）、month=YYYY-MM、from=（列表起日）、view=calendar 仍可使用，
 * 第一次變更時改寫成新的參數。
 */

export const VIEWS: readonly CalendarView[] = ['month', 'week', 'day', 'list']
/** 複製時一次最多貼上的天數 */
export const COPY_MAX_TARGETS = 62

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
/** 網址上可用的日期範圍（超出的當成無效） */
const MIN_DATE = '1970-01-01'
const MAX_DATE = '9998-12-31'
const PANEL_KEYS = ['panel', 'pday', 'slot', 'schedule', 'start', 'end'] as const
/** 舊版時段頁的參數 */
const LEGACY_KEYS = ['day', 'month', 'from', 'to'] as const

export function isIsoDate(value: string | null | undefined): value is string {
  if (!value || !ISO_DATE.test(value)) return false
  // 月曆會往前後推算幾週；9999 年底再往後就不是四位數年份，lib/date 會丟錯讓整頁壞掉
  if (value < MIN_DATE || value > MAX_DATE) return false
  try {
    dateParts(value)
    return true
  } catch {
    return false
  }
}

function isView(value: string | null): value is CalendarView {
  return VIEWS.some((v) => v === value)
}

export interface WorkspaceUrlState {
  view: CalendarView
  /** 日曆目前所在的日期 */
  cursor: string
  /**
   * 網址上的面板；沒有指定時為 none（桌面由工作區改顯示今天）。
   * mode 'slot' 的 date 為空字串表示網址只有時段 id（例如舊網址 /admin/slots/:id），工作區要先取得時段才知道日期。
   */
  panel: PanelState
  serviceId: string | null
}

export interface WorkspacePatch {
  view?: CalendarView
  cursor?: string
  panel?: PanelState
  serviceId?: string | null
}

function parsePanel(params: URLSearchParams, today: string): PanelState {
  const mode = params.get('panel')
  // 舊網址 ?day=：選取那天
  const legacyDay = params.get('day')
  if (!mode && isIsoDate(legacyDay)) return { mode: 'day', date: legacyDay }
  const pday = params.get('pday')
  const date = isIsoDate(pday) ? pday : today
  const futureDate = date < today ? today : date
  switch (mode) {
    case 'day':
      return { mode: 'day', date }
    case 'slot': {
      const slotId = params.get('slot')?.trim()
      if (!slotId) return { mode: 'none' }
      return { mode: 'slot', date: isIsoDate(pday) ? pday : '', slotId }
    }
    case 'new': {
      const start = params.get('start') ?? ''
      const end = params.get('end') ?? ''
      const times = isValidTime(start) && isValidTime(end) && end > start ? { startTime: start, endTime: end } : {}
      return { mode: 'new', date: futureDate, ...times }
    }
    case 'batch':
      return { mode: 'batch', date: futureDate }
    case 'copy': {
      const slotIds = (params.get('slot') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
      return slotIds.length > 0 ? { mode: 'copy', date, slotIds } : { mode: 'copy', date }
    }
    case 'schedule': {
      const scheduleId = params.get('schedule')?.trim()
      if (scheduleId) return { mode: 'schedule', date, scheduleId }
      // 新增行程可只帶開始（結束由面板補上一小時）；結束要有開始且晚於開始，否則只丟掉結束
      const start = params.get('start') ?? ''
      const end = params.get('end') ?? ''
      if (!isValidTime(start)) return { mode: 'schedule', date }
      const endTime = isValidTime(end) && end > start ? { endTime: end } : {}
      return { mode: 'schedule', date, startTime: start, ...endTime }
    }
    default:
      return { mode: 'none' }
  }
}

/** 網址查詢字串 → 畫面狀態；narrow 為手機窄螢幕（未指定 view 時預設日檢視） */
function parseCursor(params: URLSearchParams, today: string): string {
  const date = params.get('date')
  if (isIsoDate(date)) return date
  const day = params.get('day')
  if (isIsoDate(day)) return day
  const month = params.get('month') ?? ''
  if (isMonth(month) && isIsoDate(`${month}-01`)) return month === monthOf(today) ? today : `${month}-01`
  const from = params.get('from')
  if (isIsoDate(from)) return from
  return today
}

export interface WorkspaceUrlContext {
  today: string
  /** 手機窄螢幕：未指定 view 時預設日檢視 */
  narrow: boolean
}

/** 網址查詢字串 → 畫面狀態 */
export function parseWorkspaceSearch(params: URLSearchParams, context: WorkspaceUrlContext): WorkspaceUrlState {
  const view = params.get('view')
  const serviceId = params.get('serviceId')?.trim()
  return {
    view: isView(view) ? view : context.narrow ? 'day' : 'month',
    cursor: parseCursor(params, context.today),
    panel: parsePanel(params, context.today),
    serviceId: serviceId || null,
  }
}

function writePanel(next: URLSearchParams, panel: PanelState) {
  for (const key of PANEL_KEYS) next.delete(key)
  if (panel.mode === 'none') return
  next.set('panel', panel.mode)
  if (panel.date) next.set('pday', panel.date)
  switch (panel.mode) {
    case 'slot':
      next.set('slot', panel.slotId)
      break
    case 'new':
      if (panel.startTime && panel.endTime) {
        next.set('start', panel.startTime)
        next.set('end', panel.endTime)
      }
      break
    case 'copy':
      if (panel.slotIds?.length) next.set('slot', panel.slotIds.join(','))
      break
    case 'schedule':
      if (panel.scheduleId) next.set('schedule', panel.scheduleId)
      // 預填時間只給新增用；沒有開始時結束沒有意義（讀回時也會丟掉）
      else if (panel.startTime) {
        next.set('start', panel.startTime)
        if (panel.endTime) next.set('end', panel.endTime)
      }
      break
  }
}

/**
 * 套用變更後的查詢字串（保留其他參數）；cursor 等於今天時省略 date。
 * 網址還有舊版參數時，先把它們代表的日期與面板寫成新參數，再刪掉舊參數。
 */
export function applyWorkspacePatch(params: URLSearchParams, input: WorkspacePatch, context: WorkspaceUrlContext): URLSearchParams {
  const { today } = context
  const next = new URLSearchParams(params)
  let patch = input
  if (LEGACY_KEYS.some((key) => params.has(key))) {
    const current = parseWorkspaceSearch(params, context)
    patch = { cursor: current.cursor, ...(params.has('panel') ? {} : { panel: current.panel }), ...input }
    for (const key of LEGACY_KEYS) next.delete(key)
  }
  if (next.has('view') && !isView(next.get('view'))) next.delete('view')
  if (patch.view !== undefined) next.set('view', patch.view)
  if (patch.cursor !== undefined) {
    if (patch.cursor === today) next.delete('date')
    else next.set('date', patch.cursor)
  }
  if (patch.serviceId !== undefined) {
    if (patch.serviceId) next.set('serviceId', patch.serviceId)
    else next.delete('serviceId')
  }
  if (patch.panel !== undefined) writePanel(next, patch.panel)
  return next
}

/* ---------- 日曆範圍與切換 ---------- */

/** 該週的週日 */
export function startOfWeek(date: string): string {
  return addDays(date, -new Date(`${date}T00:00:00Z`).getUTCDay())
}

export function weekDays(cursor: string): string[] {
  const first = startOfWeek(cursor)
  return Array.from({ length: 7 }, (_, i) => addDays(first, i))
}

function monthEnd(date: string): string {
  return addDays(`${shiftMonth(monthOf(date), 1)}-01`, -1)
}

/** 目前畫面要取得資料的日期範圍（含頭尾） */
export function visibleRange(view: CalendarView, cursor: string): { from: string; to: string } {
  switch (view) {
    case 'month': {
      const grid = monthGrid(monthOf(cursor))
      return { from: grid[0][0], to: grid[grid.length - 1][6] }
    }
    case 'week': {
      const days = weekDays(cursor)
      return { from: days[0], to: days[6] }
    }
    case 'day':
      return { from: cursor, to: cursor }
    case 'list':
      return { from: `${monthOf(cursor)}-01`, to: monthEnd(cursor) }
  }
}

/** ‹ ›：月與列表一次一個月（回到本月時停在今天）、週一次 7 天、日一次 1 天 */
export function shiftCursor(view: CalendarView, cursor: string, delta: number, today: string): string {
  if (view === 'week') return addDays(cursor, 7 * delta)
  if (view === 'day') return addDays(cursor, delta)
  const month = shiftMonth(monthOf(cursor), delta)
  return month === monthOf(today) ? today : `${month}-01`
}

/** 要看到 date 時日曆該停的位置：已經看得到就不動 */
export function ensureVisible(view: CalendarView, cursor: string, date: string): string {
  if (!isIsoDate(date)) return cursor
  if (view === 'day') return date
  if (view === 'week') return startOfWeek(date) === startOfWeek(cursor) ? cursor : date
  return monthOf(date) === monthOf(cursor) ? cursor : date
}

/** 工具列標題：2026 年 12 月／2026 年 12 月 13–19 日／2026 年 12 月 16 日（三） */
export function rangeTitle(view: CalendarView, cursor: string): string {
  const c = dateParts(cursor)
  if (view === 'month' || view === 'list') return `${c.year} 年 ${c.month} 月`
  if (view === 'day') return `${c.year} 年 ${c.month} 月 ${c.day} 日（${c.weekday}）`
  const days = weekDays(cursor)
  const s = dateParts(days[0])
  const e = dateParts(days[6])
  if (s.year !== e.year) return `${s.year} 年 ${s.month} 月 ${s.day} 日 – ${e.year} 年 ${e.month} 月 ${e.day} 日`
  if (s.month !== e.month) return `${s.year} 年 ${s.month} 月 ${s.day} 日 – ${e.month} 月 ${e.day} 日`
  return `${s.year} 年 ${s.month} 月 ${s.day}–${e.day} 日`
}

/** 手機窄螢幕的短標題：2026 年 12 月／12/13–19／12/16（三） */
export function rangeTitleShort(view: CalendarView, cursor: string): string {
  if (view === 'month' || view === 'list') return rangeTitle(view, cursor)
  if (view === 'day') return shortDay(cursor)
  const days = weekDays(cursor)
  const s = dateParts(days[0])
  const e = dateParts(days[6])
  return s.month === e.month ? `${s.month}/${s.day}–${e.day}` : `${s.month}/${s.day}–${e.month}/${e.day}`
}

export function navLabels(view: CalendarView): { prev: string; next: string } {
  if (view === 'week') return { prev: '上一週', next: '下一週' }
  if (view === 'day') return { prev: '前一天', next: '後一天' }
  return { prev: '上個月', next: '下個月' }
}

/** 短日期：12/17（四） */
export function shortDay(date: string): string {
  const { month, day, weekday } = dateParts(date)
  return `${month}/${day}（${weekday}）`
}

/**
 * 面板的「身分」：身分改變時工作區會詢問未儲存的修改、清除預覽並把焦點移到面板標題。
 * 新增時段、快速排一天、新增內部行程只是日期或時間改變（例如點日曆）時身分不變，表單內容保留。
 */
export function panelIdentity(panel: PanelState): string {
  switch (panel.mode) {
    case 'none':
    case 'new':
    case 'batch':
      return panel.mode
    case 'day':
    case 'copy':
      return `${panel.mode}|${panel.date}`
    case 'slot':
      return `slot|${panel.slotId}`
    case 'schedule':
      return panel.scheduleId ? `schedule|${panel.scheduleId}` : 'schedule'
  }
}

/**
 * 網址狀態 hook。所有變更都以 replace 寫入（不增加瀏覽紀錄），
 * 上一頁直接離開這頁，不會一步步退回面板，也就不會繞過未儲存的提醒。
 */
export function useWorkspaceUrl(today: string, narrow: boolean) {
  const [params, setParams] = useSearchParams()
  const state = useMemo(() => parseWorkspaceSearch(params, { today, narrow }), [params, today, narrow])
  const update = useCallback(
    (patch: WorkspacePatch) =>
      setParams((previous) => applyWorkspacePatch(previous, patch, { today, narrow }), {
        replace: true,
        preventScrollReset: true,
        // 工作區自己的變更；未儲存提醒只攔其他來源（上一頁、側欄連結）
        state: { [WORKSPACE_NAVIGATION]: true },
      }),
    [setParams, today, narrow],
  )
  return { ...state, update }
}

/** 工作區自己改網址時放在 location.state 的標記 */
export const WORKSPACE_NAVIGATION = 'slotWorkspace'

/** 導覽是否來自工作區自己（不是上一頁／下一頁、也不是其他連結） */
export function isWorkspaceNavigation(state: unknown, historyAction: string): boolean {
  return historyAction !== 'POP' && typeof state === 'object' && state !== null && (state as Record<string, unknown>)[WORKSPACE_NAVIGATION] === true
}
