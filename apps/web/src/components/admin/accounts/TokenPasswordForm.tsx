import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { resetCsrfToken } from '../../../lib/api/client'
import { getErrorMessage, isApiError } from '../../../lib/api/errors'
import { buildLoginPath } from '../../../lib/auth'
import { acceptInvite, resetPassword } from '../../../hooks/admin/accounts/api'
import { useFragmentToken } from '../../../hooks/admin/accounts/useFragmentToken'
import LoadingState from '../ui/LoadingState'
import { focusFirstError, focusFirstErrorSoon, focusWhenReady } from '../ui/focusFirstError'
import PasswordFields from './PasswordFields'
import { validateNewPassword, type NewPasswordErrors } from './labels'

interface Props {
  /** reset：以重設連結設定新密碼；invite：接受邀請設定初始密碼 */
  kind: 'reset' | 'invite'
}

const TEXT = {
  reset: {
    title: '重設密碼',
    intro: '請設定新的登入密碼。完成後，所有已登入的裝置都需要重新登入。',
    submit: '重設密碼',
    invalid: '連結已失效、已使用或已過期。請重新申請重設密碼，並使用最新一封信件中的連結。',
    retryTo: '/admin/forgot-password',
    retryLabel: '重新申請重設密碼',
  },
  invite: {
    title: '設定密碼並啟用帳號',
    intro: '請為您的後台帳號設定登入密碼，完成後即可以電子郵件與此密碼登入。',
    submit: '設定密碼',
    invalid: '邀請連結已失效、已使用或已過期（有效期限 24 小時）。請聯絡邀請您的管理員重新寄送邀請，並使用最新一封信件中的連結。',
    retryTo: '/admin/login',
    retryLabel: '前往登入頁',
  },
} as const

/**
 * 重設密碼／接受邀請共用表單：token 從網址 fragment 讀取後以 POST 送出（不經過 SSR 或存取紀錄）。
 * 成功後清除快取與 CSRF token，以取代方式導向登入頁（帶 token 的網址不留在瀏覽紀錄）。
 */
export default function TokenPasswordForm({ kind }: Props) {
  const text = TEXT[kind]
  const token = useFragmentToken()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement>(null)
  const retryLinkRef = useRef<HTMLAnchorElement>(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState<NewPasswordErrors>({})

  const mutation = useMutation({
    mutationFn: (value: { token: string; password: string }) =>
      kind === 'reset' ? resetPassword(value.token, value.password) : acceptInvite(value.token, value.password),
    onSuccess: async () => {
      resetCsrfToken()
      queryClient.clear()
      await navigate(buildLoginPath(undefined, kind === 'reset' ? 'password-reset' : 'invite-accepted'), { replace: true })
    },
    onError: (error) => {
      if (isApiError(error) && error.code === 'VALIDATION_ERROR' && error.fieldErrors.newPassword) {
        setErrors({ newPassword: error.fieldErrors.newPassword })
        focusFirstErrorSoon(() => formRef.current)
        return
      }
      // 連結失效時表單換成說明與「重新申請」連結；其他錯誤留在表單，焦點回到送出按鈕
      if (isApiError(error) && error.code === 'TOKEN_INVALID') focusWhenReady(() => retryLinkRef.current)
      else focusWhenReady(() => formRef.current?.querySelector<HTMLElement>('button[type="submit"]'))
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!token || mutation.isPending) return
    const next = validateNewPassword(newPassword, confirmPassword)
    setErrors(next)
    if (next.newPassword || next.confirmPassword) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    mutation.mutate({ token, password: newPassword })
  }

  if (token === undefined) {
    return (
      <>
        <meta name="referrer" content="no-referrer" />
        <LoadingState label="正在讀取連結…" />
      </>
    )
  }

  const tokenInvalid = isApiError(mutation.error) && mutation.error.code === 'TOKEN_INVALID'
  const otherError =
    mutation.error && !tokenInvalid && !(isApiError(mutation.error) && mutation.error.code === 'VALIDATION_ERROR' && errors.newPassword)
      ? getErrorMessage(mutation.error)
      : null

  return (
    <>
      {/* 用戶端換頁進入時也不送出含 token 的 Referer */}
      <meta name="referrer" content="no-referrer" />
      <h1 className="text-2xl tracking-[0.08em]">{text.title}</h1>

      {token === null || tokenInvalid ? (
        <div role="alert" className="mt-6 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          <p>{token === null ? '連結不完整，請直接點選信件中的按鈕，或完整複製信件中的網址。' : text.invalid}</p>
          <Link ref={retryLinkRef} to={text.retryTo} className="mt-3 inline-block text-vermilion underline underline-offset-4">
            {text.retryLabel}
          </Link>
        </div>
      ) : (
        <form ref={formRef} onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5">
          <p className="text-ink-soft">{text.intro}</p>
          <PasswordFields
            newPassword={newPassword}
            confirmPassword={confirmPassword}
            onNewPasswordChange={(value) => {
              setNewPassword(value)
              if (errors.newPassword) setErrors((prev) => ({ ...prev, newPassword: undefined }))
            }}
            onConfirmPasswordChange={(value) => {
              setConfirmPassword(value)
              if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: undefined }))
            }}
            errors={errors}
            disabled={mutation.isPending}
          />
          {otherError && (
            <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
              {otherError}
            </p>
          )}
          <button type="submit" disabled={mutation.isPending} aria-busy={mutation.isPending} className="btn btn-primary">
            {mutation.isPending ? '處理中…' : text.submit}
          </button>
        </form>
      )}
    </>
  )
}
