import type { AdminStatus, AdminUser, MailDeliveryStatus } from '../../../hooks/admin/accounts/api'
import type { AdminRole } from '../../../lib/auth'
import { textLength } from '../../../lib/textLength'
import type { StatusTone } from '../ui/StatusBadge'

/** 帳號狀態的中文名稱與標籤色 */
export const STATUS_LABELS: Record<AdminStatus, { label: string; tone: StatusTone }> = {
  INVITED: { label: '邀請中', tone: 'info' },
  ACTIVE: { label: '啟用', tone: 'success' },
  DISABLED: { label: '停用', tone: 'muted' },
}

export const DELIVERY_LABELS: Record<MailDeliveryStatus, { label: string; tone: StatusTone }> = {
  PENDING: { label: '寄送中', tone: 'neutral' },
  SENT: { label: '已寄出', tone: 'success' },
  FAILED: { label: '寄送失敗', tone: 'danger' },
}

export const ROLE_OPTIONS: ReadonlyArray<{ value: AdminRole; label: string; description: string }> = [
  { value: 'ADMIN', label: '一般管理員', description: import.meta.env.VITE_PRIVATE_PREVIEW ? '編輯與送審內容、整理照片' : '處理預約與時段、編輯與送審內容、整理照片' },
  { value: 'SUPERVISOR', label: '主管', description: import.meta.env.VITE_PRIVATE_PREVIEW ? '另可發布到私人預覽站、回收圖片、管理帳號與查閱操作紀錄' : '另可發布內容、管理帳號與執行維護' },
]

export function isAdminRole(value: string): value is AdminRole {
  return value === 'ADMIN' || value === 'SUPERVISOR'
}

export function isAdminStatus(value: string): value is AdminStatus {
  return value === 'INVITED' || value === 'ACTIVE' || value === 'DISABLED'
}

/** 新密碼規則（與 API 相同）：10–256 字元 */
export const PASSWORD_MIN_LENGTH = 10
export const PASSWORD_MAX_LENGTH = 256
export const PASSWORD_RULE_TEXT = `至少 ${PASSWORD_MIN_LENGTH} 個字元；可用一句好記的長句，空白與中文都可以。`
export const DISPLAY_NAME_MAX_LENGTH = 50

/**
 * 顯示名稱的字數（與 API 相同）：先 NFC 正規化並去除前後空白，再以 textLength 計算（emoji 算 1 字）。
 * 例如 e + U+0301（組合用的尖音符）正規化後合併成「é」，算 1 字。邀請、編輯、個人設定都用這個。
 */
export function displayNameLength(value: string): number {
  return textLength(value.normalize('NFC').trim())
}

export interface NewPasswordErrors {
  newPassword?: string
  confirmPassword?: string
}

/**
 * 送出前的新密碼檢查（伺服器會再檢查一次）。長度的算法跟著後端實際的兩道檢查：
 * 下限是 DTO 的 MinLength（以字數計，emoji 算 1 字，見 lib/textLength）；
 * 上限是 checkNewPassword 的 String#length（emoji 算 2），與輸入框的 maxLength 屬性相同。
 */
export function validateNewPassword(newPassword: string, confirmPassword: string): NewPasswordErrors {
  const errors: NewPasswordErrors = {}
  if (!newPassword) errors.newPassword = '請輸入新密碼'
  else if (textLength(newPassword) < PASSWORD_MIN_LENGTH) errors.newPassword = `密碼至少需要 ${PASSWORD_MIN_LENGTH} 個字元`
  else if (newPassword.length > PASSWORD_MAX_LENGTH) errors.newPassword = `密碼不可超過 ${PASSWORD_MAX_LENGTH} 個字元`
  else if (!newPassword.trim()) errors.newPassword = '密碼不可只有空白'
  if (!confirmPassword) errors.confirmPassword = '請再次輸入新密碼'
  else if (newPassword !== confirmPassword) errors.confirmPassword = '兩次輸入的密碼不一致'
  return errors
}

/** 簡單的 email 格式檢查（伺服器會再檢查） */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

/** 邀請中帳號的邀請狀態說明 */
export function invitationSummary(user: AdminUser): { label: string; tone: StatusTone } | null {
  if (user.status !== 'INVITED') return null
  const invitation = user.invitation
  if (!invitation) return { label: '需重新寄送邀請', tone: 'warning' }
  if (invitation.deliveryStatus === 'FAILED') return DELIVERY_LABELS.FAILED
  if (invitation.expired) return { label: '邀請已過期', tone: 'warning' }
  return DELIVERY_LABELS[invitation.deliveryStatus]
}
