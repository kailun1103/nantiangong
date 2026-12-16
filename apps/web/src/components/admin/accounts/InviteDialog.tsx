import { useState } from 'react'
import { getErrorMessage, isApiError, type ApiError } from '../../../lib/api/errors'
import type { AdminUser } from '../../../hooks/admin/accounts/api'
import { useInviteAdminUser } from '../../../hooks/admin/accounts/useAdminUsers'
import FormField from '../ui/FormField'
import { focusFirstError, focusFirstErrorSoon, focusWhenReady } from '../ui/focusFirstError'
import AccountDialog from './AccountDialog'
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength, looksLikeEmail } from './labels'

interface Props {
  open: boolean
  onClose: () => void
  /** 邀請成功且信件已寄出 */
  onInvited: (user: AdminUser) => void
  /** 帳號已建立但寄信失敗（502）：關閉對話框，由列表提示並提供重送 */
  onMailFailed: (email: string, message: string) => void
}

interface Errors {
  email?: string
  displayName?: string
}

/** 只有 Email、顯示名稱兩個欄位；其他欄位的錯誤（例如角色）改在對話框下方整體顯示，不會看不到 */
function hasVisibleFieldErrors(error: unknown): error is ApiError {
  return isApiError(error) && Boolean(error.fieldErrors.email || error.fieldErrors.displayName)
}

/**
 * 邀請管理員：Email、顯示名稱。後台只有一種身分，新帳號一律是管理員（SUPERVISOR），不提供角色選擇。
 * 父元件每次開啟時換 key，讓欄位從空白開始；關閉時保持掛載，焦點才能回到觸發按鈕。
 */
export default function InviteDialog({ open, onClose, onInvited, onMailFailed }: Props) {
  const [email, setEmail] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const mutation = useInviteAdminUser()

  function close() {
    if (!mutation.isPending) onClose()
  }

  function submit() {
    const trimmedEmail = email.trim()
    const trimmedName = displayName.trim()
    const next: Errors = {}
    if (!trimmedEmail) next.email = '請輸入電子郵件'
    else if (!looksLikeEmail(trimmedEmail)) next.email = '電子郵件格式不正確'
    if (!trimmedName) next.displayName = '請輸入顯示名稱'
    else if (displayNameLength(trimmedName) > DISPLAY_NAME_MAX_LENGTH) next.displayName = `顯示名稱請在 ${DISPLAY_NAME_MAX_LENGTH} 字以內`
    setErrors(next)
    if (next.email || next.displayName) {
      requestAnimationFrame(() => focusFirstError(document.querySelector<HTMLDialogElement>('dialog[open]')))
      return
    }
    mutation.mutate(
      { email: trimmedEmail, displayName: trimmedName, role: 'SUPERVISOR' },
      {
        onSuccess: (user) => onInvited(user),
        onError: (error) => {
          if (isApiError(error) && error.code === 'MAIL_DELIVERY_FAILED') {
            onMailFailed(trimmedEmail, error.message)
            return
          }
          if (hasVisibleFieldErrors(error)) {
            setErrors({ email: error.fieldErrors.email, displayName: error.fieldErrors.displayName })
            focusFirstErrorSoon(() => document.querySelector<HTMLDialogElement>('dialog[open]'))
            return
          }
          focusWhenReady(() => document.querySelector<HTMLElement>('dialog[open] button[type="submit"]'))
        },
      },
    )
  }

  const hasFieldErrors = hasVisibleFieldErrors(mutation.error)
  const generalError =
    mutation.error && !hasFieldErrors && !(isApiError(mutation.error) && mutation.error.code === 'MAIL_DELIVERY_FAILED')
      ? getErrorMessage(mutation.error)
      : null

  return (
    <AccountDialog
      open={open}
      title="邀請管理員"
      description="對方會收到 24 小時內有效的邀請信，開啟連結設定密碼後，就能以管理員身分登入後台。"
      submitLabel="送出邀請"
      pending={mutation.isPending}
      error={generalError}
      onSubmit={submit}
      onClose={close}
    >
      <FormField label="Email" required error={errors.email}>
        {(control) => (
          <input
            {...control}
            type="email"
            name="email"
            autoComplete="off"
            inputMode="email"
            maxLength={254}
            value={email}
            disabled={mutation.isPending}
            onChange={(e) => {
              setEmail(e.target.value)
              if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }))
            }}
            className="field"
          />
        )}
      </FormField>
      <FormField label="顯示名稱" required error={errors.displayName} count={{ value: displayNameLength(displayName), max: DISPLAY_NAME_MAX_LENGTH }}>
        {(control) => (
          <input
            {...control}
            type="text"
            name="displayName"
            autoComplete="off"
            value={displayName}
            disabled={mutation.isPending}
            onChange={(e) => {
              setDisplayName(e.target.value)
              if (errors.displayName) setErrors((prev) => ({ ...prev, displayName: undefined }))
            }}
            className="field"
          />
        )}
      </FormField>
    </AccountDialog>
  )
}
