import type { AdminStatus, AdminUser, MailDeliveryStatus } from '../../../hooks/admin/accounts/api'
import type { AdminRole } from '../../../lib/auth'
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
  { value: 'ADMIN', label: '一般管理員', description: '處理預約與時段、編輯與送審內容、整理照片' },
  { value: 'SUPERVISOR', label: '主管', description: '另可發布內容、管理帳號與執行維護' },
]

export function isAdminRole(value: string): value is AdminRole {
  return value === 'ADMIN' || value === 'SUPERVISOR'
}

export function isAdminStatus(value: string): value is AdminStatus {
  return value === 'INVITED' || value === 'ACTIVE' || value === 'DISABLED'
}

/** 新密碼規則（與 API 相同）：12–256 字元 */
export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 256
export const PASSWORD_RULE_TEXT = `至少 ${PASSWORD_MIN_LENGTH} 個字元；可用一句好記的長句，空白與中文都可以。`
export const DISPLAY_NAME_MAX_LENGTH = 50

export interface NewPasswordErrors {
  newPassword?: string
  confirmPassword?: string
}

/** 送出前的新密碼檢查（伺服器會再檢查一次） */
export function validateNewPassword(newPassword: string, confirmPassword: string): NewPasswordErrors {
  const errors: NewPasswordErrors = {}
  if (!newPassword) errors.newPassword = '請輸入新密碼'
  else if (newPassword.length < PASSWORD_MIN_LENGTH) errors.newPassword = `密碼至少需要 ${PASSWORD_MIN_LENGTH} 個字元`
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
