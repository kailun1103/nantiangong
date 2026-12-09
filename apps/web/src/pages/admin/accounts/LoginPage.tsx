import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { adminMeta } from '../../../lib/seo'
import { resetCsrfToken } from '../../../lib/api/client'
import { getErrorMessage, isApiError } from '../../../lib/api/errors'
import { parseLoginReason, safeAdminNext, type LoginReason } from '../../../lib/auth'
import { authKeys } from '../../../lib/query/keys'
import { login } from '../../../hooks/admin/accounts/api'
import { fetchCurrentAdmin } from '../../../hooks/admin/useMe'
import Notice from '../../../components/ui/Notice'
import FormField from '../../../components/admin/ui/FormField'
import { focusFirstError, focusFirstErrorSoon, focusWhenReady } from '../../../components/admin/ui/focusFirstError'

export function meta() {
  return adminMeta('登入')
}

const REASON_MESSAGES: Record<Exclude<LoginReason, 'expired'>, string> = {
  'password-changed': '密碼已變更，所有裝置都已登出。請以新密碼重新登入。',
  'password-reset': '密碼已重設，所有裝置都已登出。請以新密碼登入。',
  'invite-accepted': '帳號已啟用。請以電子郵件與剛設定的密碼登入。',
}

interface FieldErrors {
  email?: string
  password?: string
}

/**
 * 後台登入：錯誤訊息一致（不透露帳號是否存在）；成功後重設 CSRF token、清除上一位使用者的快取、
 * 重新取得目前帳號，再導向 next（只接受站內後台路徑）。
 * 不經 useMutation：登入失敗的 401 不應觸發「登入已過期」的全域處理。
 */
export default function LoginPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement>(null)
  const reason = parseLoginReason(params.get('reason'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    const nextErrors: FieldErrors = {}
    if (!email.trim()) nextErrors.email = '請輸入電子郵件'
    if (!password) nextErrors.password = '請輸入密碼'
    setFieldErrors(nextErrors)
    setError(null)
    if (nextErrors.email || nextErrors.password) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }

    setPending(true)
    try {
      await login({ email: email.trim(), password })
      resetCsrfToken()
      queryClient.clear()
      await queryClient.fetchQuery({ queryKey: authKeys.me, queryFn: ({ signal }) => fetchCurrentAdmin(signal) })
      await navigate(safeAdminNext(params.get('next')), { replace: true })
    } catch (caught) {
      setPending(false)
      setPassword('')
      if (isApiError(caught) && caught.code === 'VALIDATION_ERROR' && Object.keys(caught.fieldErrors).length > 0) {
        setFieldErrors({ email: caught.fieldErrors.email, password: caught.fieldErrors.password })
        focusFirstErrorSoon(() => formRef.current)
        return
      }
      setError(getErrorMessage(caught))
      // 帳密錯誤等：密碼已清空，焦點回到密碼欄方便重新輸入（送出中欄位停用，焦點原本會掉到 body）
      focusWhenReady(() => formRef.current?.querySelector<HTMLElement>('input[name="password"]'))
    }
  }

  return (
    <>
      <h1 className="text-2xl tracking-[0.08em]">登入後台</h1>
      {reason === 'expired' && (
        <Notice title="登入已過期" className="mt-6">
          為保護資料安全，請重新登入後繼續。
        </Notice>
      )}
      {reason !== null && reason !== 'expired' && (
        <p role="status" className="mt-6 border-l-2 border-[#3d6b47] bg-[#eef4ee] px-4 py-3 text-ink-soft">
          {REASON_MESSAGES[reason]}
        </p>
      )}

      <form ref={formRef} onSubmit={(e) => void submit(e)} noValidate className="mt-6 flex flex-col gap-5">
        <FormField label="Email" required error={fieldErrors.email}>
          {(control) => (
            <input
              {...control}
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              maxLength={254}
              value={email}
              disabled={pending}
              onChange={(e) => setEmail(e.target.value)}
              className="field"
            />
          )}
        </FormField>
        <FormField label="密碼" required error={fieldErrors.password}>
          {(control) => (
            <input
              {...control}
              type="password"
              name="password"
              autoComplete="current-password"
              maxLength={256}
              value={password}
              disabled={pending}
              onChange={(e) => setPassword(e.target.value)}
              className="field"
            />
          )}
        </FormField>
        {error && (
          <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
            {error}
          </p>
        )}
        <button type="submit" disabled={pending} aria-busy={pending} className="btn btn-primary">
          {pending ? '登入中…' : '登入'}
        </button>
      </form>
      <p className="mt-6 text-center">
        <Link to="/admin/forgot-password" className="text-ink-soft underline underline-offset-4 hover:text-vermilion">
          忘記密碼？
        </Link>
      </p>
    </>
  )
}
