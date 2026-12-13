import { useState } from 'react'
import { getErrorMessage, isApiError } from '../../../lib/api/errors'
import type { AdminRole } from '../../../lib/auth'
import type { AdminUser } from '../../../hooks/admin/accounts/api'
import { useUpdateAdminUser } from '../../../hooks/admin/accounts/useAdminUsers'
import FormField from '../ui/FormField'
import { focusFirstError, focusFirstErrorSoon, focusWhenReady } from '../ui/focusFirstError'
import AccountDialog from './AccountDialog'
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength, isAdminRole, ROLE_OPTIONS } from './labels'

interface Props {
  /** role：變更角色；displayName：修改顯示名稱 */
  mode: 'role' | 'displayName'
  user: AdminUser | null
  /** 被修改的是否為目前登入者 */
  isSelf: boolean
  onClose: () => void
  onSaved: (user: AdminUser) => void
}

/**
 * 修改角色或顯示名稱。角色變更會讓對方立即登出；最後一位啟用中主管的保護由 API 判斷，
 * 被擋下時對話框保持開啟並顯示原因。父元件每次開啟時換 key，欄位從該帳號目前的值開始。
 */
export default function EditUserDialog({ mode, user, isSelf, onClose, onSaved }: Props) {
  const [role, setRole] = useState<AdminRole>(user?.role ?? 'ADMIN')
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [fieldError, setFieldError] = useState<string | undefined>()
  const mutation = useUpdateAdminUser()

  function submit() {
    if (!user) return
    if (mode === 'displayName') {
      const trimmed = displayName.trim()
      const problem = !trimmed ? '請輸入顯示名稱' : displayNameLength(trimmed) > DISPLAY_NAME_MAX_LENGTH ? `顯示名稱請在 ${DISPLAY_NAME_MAX_LENGTH} 字以內` : undefined
      setFieldError(problem)
      if (problem) {
        requestAnimationFrame(() => focusFirstError(document.querySelector<HTMLDialogElement>('dialog[open]')))
        return
      }
      if (trimmed === user.displayName) {
        onClose()
        return
      }
      mutation.mutate({ id: user.id, payload: { displayName: trimmed } }, { onSuccess: onSaved, onError: focusAfterError })
      return
    }
    if (role === user.role) {
      onClose()
      return
    }
    mutation.mutate({ id: user.id, payload: { role } }, { onSuccess: onSaved, onError: focusAfterError })
  }

  // 送出中按鈕停用，失敗後焦點會掉到 body：有欄位錯誤移到該欄位，否則回到送出按鈕
  function focusAfterError(error: unknown) {
    const dialog = () => document.querySelector<HTMLDialogElement>('dialog[open]')
    if (isApiError(error) && error.fieldErrors[mode]) focusFirstErrorSoon(dialog)
    else focusWhenReady(() => document.querySelector<HTMLElement>('dialog[open] button[type="submit"]'))
  }

  const apiFieldError = isApiError(mutation.error) ? mutation.error.fieldErrors[mode] : undefined
  const generalError = mutation.error && !apiFieldError ? getErrorMessage(mutation.error) : null
  const title = mode === 'role' ? '變更角色' : '修改顯示名稱'

  return (
    <AccountDialog
      open={user !== null}
      title={user ? `${title}：${user.displayName}` : title}
      description={
        mode === 'role'
          ? isSelf
            ? '變更自己的角色後，需要重新登入。必須至少保留一位啟用中的主管。'
            : import.meta.env.VITE_PRIVATE_PREVIEW
              ? '變更後立即套用新權限。請對方重新整理後台以更新選單。'
              : '變更後對方會立即登出，下次登入套用新的權限。必須至少保留一位啟用中的主管。'
          : undefined
      }
      submitLabel="儲存"
      pending={mutation.isPending}
      error={generalError}
      onSubmit={submit}
      onClose={() => {
        if (!mutation.isPending) onClose()
      }}
    >
      {mode === 'role' ? (
        <FormField label="角色" required description={ROLE_OPTIONS.find((option) => option.value === role)?.description}>
          {(control) => (
            <select
              {...control}
              name="role"
              value={role}
              disabled={mutation.isPending}
              onChange={(e) => {
                if (isAdminRole(e.target.value)) setRole(e.target.value)
              }}
              className="field"
            >
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
        </FormField>
      ) : (
        <FormField
          label="顯示名稱"
          required
          error={fieldError ?? apiFieldError}
          count={{ value: displayNameLength(displayName), max: DISPLAY_NAME_MAX_LENGTH }}
        >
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
                if (fieldError) setFieldError(undefined)
              }}
              className="field"
            />
          )}
        </FormField>
      )}
    </AccountDialog>
  )
}
