/*
 * 時段行事曆：工作區（SlotsPage）與右側面板之間的共用型別。
 * 工作區負責網址狀態、日曆、提示訊息與未儲存確認；面板只透過 PanelHost 與工作區溝通。
 */

import type { AdminSlot, InternalSchedule } from '../../../../hooks/admin/booking/types'

export type CalendarView = 'month' | 'week' | 'day' | 'list'

/** 右側面板目前顯示的內容；date 為面板所屬的台北日期 */
export type PanelState =
  | { mode: 'none' }
  | { mode: 'day'; date: string }
  | { mode: 'slot'; date: string; slotId: string }
  | { mode: 'new'; date: string; startTime?: string; endTime?: string }
  | { mode: 'batch'; date: string }
  | { mode: 'copy'; date: string; slotIds?: string[] }
  /** 新增內部行程時可帶預填的開始／結束時間（HH:MM，例如從快速新增選單帶入）；編輯既有行程時不用 */
  | { mode: 'schedule'; date: string; scheduleId?: string; startTime?: string; endTime?: string }

export type PanelMode = PanelState['mode']

/** 快速新增選單的選項：新增時段／快速排一天／內部行程 */
export type QuickAddKind = 'slot' | 'batch' | 'schedule'

/**
 * 在日曆上點兩下（觸控：長按）要求開啟快速新增選單。
 * startTime 只有在週／日檢視點在空白時間上時才有（以 30 分鐘為單位）；月檢視沒有。
 * x／y 為游標（或手指）的視窗座標，選單貼著這個位置出現。
 */
export interface QuickAddRequest {
  date: string
  startTime?: string
  x: number
  y: number
}

/** 日曆上的即時預覽（虛線框、複製目標標記） */
export type CalendarPreview =
  | { kind: 'slot'; date: string; startTime: string; endTime: string; slotId?: string }
  | { kind: 'batch'; date: string; items: PreviewItem[] }
  | { kind: 'copy'; sourceDate: string; targets: CopyTargetPreview[] }
  | { kind: 'schedule'; date: string; allDay: boolean; startTime?: string; endTime?: string; scheduleId?: string }

export interface PreviewItem {
  startTime: string
  endTime: string
  /** false：重疊或無法建立，不會建立 */
  ok: boolean
}

export interface CopyTargetPreview {
  date: string
  /** 可以建立的段數 */
  ok: number
  /** 選取的來源段數 */
  total: number
  items: PreviewItem[]
}

export interface NotifyOptions {
  /** 提供時提示訊息會帶「復原」按鈕；按下後執行 */
  undo?: () => Promise<void> | void
}

/** 面板呼叫工作區的方法 */
export interface PanelHost {
  /** 切換面板；目前面板有未儲存的修改時，工作區會先詢問是否放棄 */
  open(next: PanelState): void
  /** 回到這天的時段清單（桌面）或關閉面板（手機） */
  close(): void
  /** 畫面下方的提示訊息，可附「復原」 */
  notify(message: string, options?: NotifyOptions): void
  /** 面板回報是否有未儲存的修改（工作區切換前會確認） */
  setDirty(dirty: boolean): void
  /** 日曆上的即時預覽；面板卸載時工作區會自動清除 */
  setPreview(preview: CalendarPreview | null): void
}

/* ---------- 日曆檢視（MonthView／TimeGridView／ListView）的 props；資料與狀態都由工作區提供 ---------- */

export interface CopyModeInfo {
  sourceDate: string
  targets: string[]
}

export interface CalendarCommonProps {
  /** 台北今天 */
  today: string
  /** 可見範圍內的時段（已套用服務篩選） */
  slots: AdminSlot[]
  /** 可見範圍內的內部行程 */
  schedules: InternalSchedule[]
  /** 面板所屬日期（日曆上標示選取） */
  selectedDate: string | null
  selectedSlotId: string | null
  selectedScheduleId: string | null
  /** 目前面板模式：copy／batch 時不顯示滑鼠移過的「＋ HH:MM」 */
  panelMode: PanelMode
  preview: CalendarPreview | null
  /** 複製模式；非 null 時點日期（格子、欄、標頭）一律呼叫 onPickDay，由工作區切換選取 */
  copy: CopyModeInfo | null
  onPickDay(date: string): void
  onOpenSlot(slotId: string, date: string): void
  onOpenSchedule(scheduleId: string, date: string): void
  /**
   * 點兩下空白處（月：日期格子；週／日：空白時間）或觸控長按時呼叫；工作區顯示快速新增選單。
   * 過去的日期、複製模式、點在時段或內部行程上時不要呼叫。未提供時不處理。
   */
  onQuickAdd?(request: QuickAddRequest): void
}

export interface MonthViewProps extends CalendarCommonProps {
  /** YYYY-MM */
  month: string
  /** 格子右上角「＋」：在這天新增時段（過去的日期不顯示） */
  onAddSlot(date: string): void
}

export interface TimeGridViewProps extends CalendarCommonProps {
  /** 週檢視 7 天、日檢視 1 天 */
  days: string[]
  /** 台北現在幾分（0–1439），畫「現在」紅線用 */
  nowMinutes: number
  /**
   * 點空白時間（不在時段上、不在內部行程範圍內、不是過去的日期），startTime 以 30 分鐘為單位。
   * 工作區決定要開新時段或改變快速排一天的日期。點在內部行程範圍內請呼叫 onOpenSchedule。
   */
  onTimeClick(date: string, startTime: string): void
}

export interface ListViewProps {
  /** 這個月的時段（已套用服務篩選） */
  slots: AdminSlot[]
  selectedSlotId: string | null
  onOpenSlot(slotId: string, date: string): void
  onNewSlot(): void
}

/* ---------- 面板 props ---------- */

export interface DayPanelProps {
  host: PanelHost
  state: Extract<PanelState, { mode: 'day' }>
  /** 台北今天（過去的日期只能複製） */
  today: string
  /** 工具列的服務篩選（booking_services.id）；null 表示全部 */
  serviceId: string | null
}

export interface SlotEditorPanelProps {
  host: PanelHost
  /** mode 'new'：日期／時間可能因使用者點日曆而改變，面板要同步這兩個欄位但保留其他欄位 */
  state: Extract<PanelState, { mode: 'slot' | 'new' }>
}

export interface BatchPanelProps {
  host: PanelHost
  /** 點日曆其他日期時 date 會改變；面板同步日期、保留其他欄位 */
  state: Extract<PanelState, { mode: 'batch' }>
}

export interface CopyDayPanelProps {
  host: PanelHost
  state: Extract<PanelState, { mode: 'copy' }>
  /** 要貼上的日期（工作區持有；複製模式下點日曆會切換選取） */
  targets: string[]
  onTargetsChange(targets: string[]): void
  /** 顯示或離開建立結果畫面（工作區據此收起上方的選日期說明） */
  onResultShown?(shown: boolean): void
}

export interface SchedulePanelProps {
  host: PanelHost
  /** scheduleId 未提供時為新增；新增時 date 可能因點日曆而改變 */
  state: Extract<PanelState, { mode: 'schedule' }>
}
