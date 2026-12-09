/** 改期按鈕的 id；面板關閉後焦點回到這裡（詳細頁只有一組操作，固定 id 不會重複） */
export const RESCHEDULE_TRIGGER_ID = 'appointment-reschedule-trigger'

export function focusRescheduleTrigger(): void {
  requestAnimationFrame(() => document.getElementById(RESCHEDULE_TRIGGER_ID)?.focus())
}
