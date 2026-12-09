import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { adminMeta } from '../../../lib/seo'
import { getErrorMessage, isApiError } from '../../../lib/api/errors'
import { requestPasswordReset } from '../../../hooks/admin/accounts/api'
import FormField from '../../../components/admin/ui/FormField'
import { focusFirstError, focusFirstErrorSoon, focusWhenReady } from '../../../components/admin/ui/focusFirstError'
import { looksLikeEmail } from '../../../components/admin/accounts/labels'

export function meta() {
  return adminMeta('忘記密碼')
}

/**
 * 忘記密碼：不論帳號是否存在都顯示伺服器的同一段中性訊息（role=status）。
 * 送出後可再次申請（例如沒收到信），新連結會讓舊連結失效。
 */
export default function ForgotPasswordPage() {
  const formRef = useRef<HTMLFormElement>(null)
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState<string | undefined>()
  const mutation = useMutation({
    mutationFn: requestPasswordReset,
    onError: (error) => {
      if (isApiError(error) && error.fieldErrors.email) {
        setEmailError(error.fieldErrors.email)
        focusFirstErrorSoon(() => formRef.current)
        return
      }
      focusWhenReady(() => formRef.current?.querySelector<HTMLElement>('button[type="submit"]'))
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (mutation.isPending) return
    const trimmed = email.trim()
    const problem = !trimmed ? '請輸入電子郵件' : !looksLikeEmail(trimmed) ? '電子郵件格式不正確' : undefined
    setEmailError(problem)
    if (problem) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    mutation.mutate(trimmed)
  }

  const generalError = mutation.error && !(isApiError(mutation.error) && mutation.error.fieldErrors.email) ? getErrorMessage(mutation.error) : null

  return (
    <>
      <h1 className="text-2xl tracking-[0.08em]">忘記密碼</h1>
      <p className="mt-4 text-ink-soft">輸入後台帳號的電子郵件，我們會寄出重設密碼的連結（30 分鐘內有效，只能使用一次）。</p>

      <div aria-live="polite">
        {mutation.data && (
          <p role="status" className="mt-6 border-l-2 border-[#3d6b47] bg-[#eef4ee] px-4 py-3 text-ink-soft">
            {mutation.data}
          </p>
        )}
      </div>

      <form ref={formRef} onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5">
        <FormField label="Email" required error={emailError}>
          {(control) => (
            <input
              {...control}
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              maxLength={254}
              value={email}
              disabled={mutation.isPending}
              onChange={(e) => {
                setEmail(e.target.value)
                if (emailError) setEmailError(undefined)
              }}
              className="field"
            />
          )}
        </FormField>
        {generalError && (
          <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
            {generalError}
          </p>
        )}
        <button type="submit" disabled={mutation.isPending} aria-busy={mutation.isPending} className="btn btn-primary">
          {mutation.isPending ? '寄送中…' : mutation.data ? '重新寄送重設連結' : '寄送重設連結'}
        </button>
      </form>
      <p className="mt-6 text-center">
        <Link to="/admin/login" className="text-ink-soft underline underline-offset-4 hover:text-vermilion">
          返回登入
        </Link>
      </p>
    </>
  )
}
