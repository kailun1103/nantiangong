import { useState } from 'react'
import { getErrorMessage, isApiError } from '../../../lib/api/errors'
import { ROLE_LABELS } from '../../../lib/auth'
import type { AdminUser } from '../../../hooks/admin/accounts/api'
import { useUpdateAdminUser } from '../../../hooks/admin/accounts/useAdminUsers'
import FormField from '../ui/FormField'
import { focusFirstError, focusFirstErrorSoon, focusWhenReady } from '../ui/focusFirstError'
import AccountDialog from './AccountDialog'
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength, ROLE_DESCRIPTIONS } from './labels'

interface Props {
  /** promote：把舊的「一般管理員」改為管理員；displayName：修改顯示名稱 */
  mode: 'promote' | 'displayName'
  user: AdminUser | null
  /** 被修改的是否為目前登入者 */
  isSelf: boolean
  onClose: () => void
  onSaved: (user: AdminUser) => void
}

/**
 * 修改顯示名稱，或把舊的「一般管理員」帳號改為管理員（後台只有一種身分，不提供角色選單）。
 * 改為管理員會讓對方立即登出；失敗時對話框保持開啟並顯示原因。父元件每次開啟時換 key，欄位從該帳號目前的值開始。
 */
export default function EditUserDialog({ mode, user, isSelf, onClose, onSaved }: Props) {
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
    if (user.role === 'SUPERVISOR') {
      onClose()
      return
    }
    mutation.mutate({ id: user.id, payload: { role: 'SUPERVISOR' } }, { onSuccess: onSaved, onError: focusAfterError })
  }

  // 送出中按鈕停用，失敗後焦點會掉到 body：顯示名稱有欄位錯誤時移到該欄位，否則回到送出按鈕
  function focusAfterError(error: unknown) {
    const dialog = () => document.querySelector<HTMLDialogElement>('dialog[open]')
    if (mode === 'displayName' && isApiError(error) && error.fieldErrors.displayName) focusFirstErrorSoon(dialog)
    else focusWhenReady(() => document.querySelector<HTMLElement>('dialog[open] button[type="submit"]'))
  }

  const apiFieldError = mode === 'displayName' && isApiError(mutation.error) ? mutation.error.fieldErrors.displayName : undefined
  const generalError = mutation.error && !apiFieldError ? getErrorMessage(mutation.error) : null
  const title = mode === 'promote' ? '改為管理員' : '修改顯示名稱'

  return (
    <AccountDialog
      open={user !== null}
      title={user ? `${title}：${user.displayName}` : title}
      description={
        mode === 'promote'
          ? import.meta.env.VITE_PRIVATE_PREVIEW
            ? '改為管理員後立即生效。請對方重新整理後台，選單就會更新。'
            : isSelf
              ? '改為管理員後，需要重新登入。'
              : '改為管理員後，對方會立即登出，重新登入後就能使用全部功能。'
          : undefined
      }
      submitLabel={mode === 'promote' ? '改為管理員' : '儲存'}
      pending={mutation.isPending}
      error={generalError}
      onSubmit={submit}
      onClose={() => {
        if (!mutation.isPending) onClose()
      }}
    >
      {mode === 'promote' ? (
        <dl className="grid gap-3 text-[0.9375rem]">
          <div>
            <dt className="font-medium">目前：{user ? ROLE_LABELS[user.role] : ''}</dt>
            <dd className="mt-1 text-ink-soft">{user ? ROLE_DESCRIPTIONS[user.role] : ''}</dd>
          </div>
          <div>
            <dt className="font-medium">改為：{ROLE_LABELS.SUPERVISOR}</dt>
            <dd className="mt-1 text-ink-soft">{ROLE_DESCRIPTIONS.SUPERVISOR}</dd>
          </div>
        </dl>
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
