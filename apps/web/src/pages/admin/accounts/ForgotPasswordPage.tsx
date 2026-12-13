import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { adminMeta } from '../../../lib/seo'
import { getErrorMessage, isApiError } from '../../../lib/api/errors'
import { requestPasswordReset } from '../../../hooks/admin/accounts/api'
import { useHydrated } from '../../../hooks/useHydrated'
import FormField from '../../../components/admin/ui/FormField'
import { focusFirstError, focusFirstErrorSoon, focusWhenReady } from '../../../components/admin/ui/focusFirstError'
import { looksLikeEmail } from '../../../components/admin/accounts/labels'

export function meta() {
  return adminMeta('忘記密碼')
}

/**
 * 忘記密碼：不論帳號是否存在都顯示伺服器的同一段中性訊息（role=status）。
 * 送出後可再次申請（例如沒收到信），新連結會讓舊連結失效。
 * 表單由伺服器先畫出，和登入頁相同：Email 欄不受 React 控制（接手前輸入的內容保留），
 * 表單一律 POST，送出鈕在 React 接手前停用並顯示「載入中…」（Email 不會出現在網址）。
 */
export default function ForgotPasswordPage() {
  const hydrated = useHydrated()
  const formRef = useRef<HTMLFormElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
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
    const trimmed = (emailRef.current?.value ?? '').trim()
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

      <form ref={formRef} method="post" onSubmit={submit} noValidate className="mt-6 flex flex-col gap-5">
        <FormField label="Email" required error={emailError}>
          {(control) => (
            <input
              {...control}
              ref={emailRef}
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              maxLength={254}
              disabled={mutation.isPending}
              onChange={() => {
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
        {/* 接手前停用：按鈕文字就是原因，螢幕閱讀器讀到的名稱與畫面相同 */}
        <button
          type="submit"
          disabled={mutation.isPending || !hydrated}
          aria-busy={mutation.isPending || !hydrated}
          className="btn btn-primary"
        >
          {!hydrated ? '載入中…' : mutation.isPending ? '寄送中…' : mutation.data ? '重新寄送重設連結' : '寄送重設連結'}
        </button>
        <noscript>
          <p className="text-[0.9375rem] text-ink-muted">需要開啟瀏覽器的 JavaScript 才能寄送，請開啟後重新整理此頁。</p>
        </noscript>
      </form>
      <p className="mt-6 text-center">
        <Link to="/admin/login" className="text-ink-soft underline underline-offset-4 hover:text-vermilion">
          返回登入
        </Link>
      </p>
    </>
  )
}
