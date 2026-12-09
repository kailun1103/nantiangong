/*
 * 線上預約的固定規則與文字。
 * 可預約的服務、日期與時段一律來自 API（宮方在後台建立），這裡不產生任何示範日期。
 */

/** 欄位字數上限，與 API 驗證相同 */
export const APPOINTMENT_LIMITS = { name: 30, lineId: 50, note: 300 } as const

export const APPOINTMENT_STEPS = ['選擇服務', '日期時段', '聯絡資料', '確認資料'] as const

export const APPOINTMENT_DESCRIPTION =
  '線上申請服務預約：選擇服務、日期與時段並留下聯絡方式，送出後由宮方人工確認，確認前預約尚未成立。'

/** 申請送出後的狀態說明 */
export const PENDING_CONFIRMATION_NOTE = '申請已送出，目前為「待宮方確認」。宮方會以電話或 LINE 與您聯繫確認，確認後預約才算成立。'
