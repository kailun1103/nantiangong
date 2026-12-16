import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { adminMeta } from '../../../lib/seo'
import { getErrorMessage, isApiError } from '../../../lib/api/errors'
import { ROLE_LABELS } from '../../../lib/auth'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import { useLogoutAll } from '../../../hooks/admin/useLogout'
import { useChangePassword, useUpdateProfile } from '../../../hooks/admin/accounts/useOwnAccount'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import ConfirmDialog from '../../../components/admin/ui/ConfirmDialog'
import FormField from '../../../components/admin/ui/FormField'
import { focusFirstError, focusFirstErrorSoon, focusWhenReady } from '../../../components/admin/ui/focusFirstError'
import { useToast } from '../../../components/admin/ui/useToast'
import PasswordFields from '../../../components/admin/accounts/PasswordFields'
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength, validateNewPassword, type NewPasswordErrors } from '../../../components/admin/accounts/labels'

export function meta() {
  return adminMeta('個人設定')
}

function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line py-8 first:pt-0 last:border-b-0">
      <h2 className="text-xl tracking-[0.06em]">{title}</h2>
      {description && <p className="mt-2 max-w-[40em] text-ink-soft">{description}</p>}
      <div className="mt-5 max-w-md">{children}</div>
    </section>
  )
}

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
      {children}
    </p>
  )
}

/** 顯示名稱：送出後更新外框名稱 */
function DisplayNameForm() {
  const admin = useCurrentAdmin()
  const toast = useToast()
  const formRef = useRef<HTMLFormElement>(null)
  const [displayName, setDisplayName] = useState(admin.displayName)
  const [fieldError, setFieldError] = useState<string | undefined>()
  const mutation = useUpdateProfile()
  const trimmed = displayName.trim()
  const length = displayNameLength(displayName)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (mutation.isPending) return
    const problem = !trimmed ? '請輸入顯示名稱' : length > DISPLAY_NAME_MAX_LENGTH ? `顯示名稱請在 ${DISPLAY_NAME_MAX_LENGTH} 字以內` : undefined
    setFieldError(problem)
    if (problem) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    mutation.mutate(
      { displayName: trimmed },
      {
        onSuccess: (me) => {
          setDisplayName(me.displayName)
          toast.success('已更新顯示名稱')
        },
        onError: (error) => {
          if (isApiError(error) && error.fieldErrors.displayName) {
            setFieldError(error.fieldErrors.displayName)
            focusFirstErrorSoon(() => formRef.current)
            return
          }
          focusWhenReady(() => formRef.current?.querySelector<HTMLElement>('button[type="submit"]'))
        },
      },
    )
  }

  const generalError = mutation.error && !(isApiError(mutation.error) && mutation.error.fieldErrors.displayName) ? getErrorMessage(mutation.error) : null

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-5">
      <dl className="grid grid-cols-[5rem_1fr] gap-y-2">
        <dt className="text-ink-muted">Email</dt>
        <dd className="break-all">{admin.email}</dd>
        <dt className="text-ink-muted">角色</dt>
        <dd>{ROLE_LABELS[admin.role]}</dd>
      </dl>
      <FormField
        label="顯示名稱"
        required
        description="顯示在後台與操作紀錄中。登入用的 Email 無法自行更換，如需更換請洽網站維護人員。"
        error={fieldError}
        count={{ value: length, max: DISPLAY_NAME_MAX_LENGTH }}
      >
        {(control) => (
          <input
            {...control}
            type="text"
            name="displayName"
            autoComplete="name"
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
      {generalError && <ErrorText>{generalError}</ErrorText>}
      <div>
        <button
          type="submit"
          disabled={mutation.isPending || trimmed === admin.displayName}
          aria-busy={mutation.isPending}
          className="btn btn-primary btn-sm"
        >
          {mutation.isPending ? '儲存中…' : '儲存顯示名稱'}
        </button>
      </div>
    </form>
  )
}

interface PasswordErrors extends NewPasswordErrors {
  currentPassword?: string
}

/** 變更密碼：成功後伺服器撤銷所有登入，畫面回登入頁並提示以新密碼登入 */
function ChangePasswordForm() {
  const admin = useCurrentAdmin()
  const formRef = useRef<HTMLFormElement>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState<PasswordErrors>({})
  const mutation = useChangePassword()

  function submit(e: FormEvent) {
    e.preventDefault()
    if (mutation.isPending) return
    const next: PasswordErrors = { ...validateNewPassword(newPassword, confirmPassword) }
    if (!currentPassword) next.currentPassword = '請輸入目前密碼'
    else if (newPassword && newPassword === currentPassword) next.newPassword = '新密碼不可與目前密碼相同'
    setErrors(next)
    if (next.currentPassword || next.newPassword || next.confirmPassword) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    mutation.mutate(
      { currentPassword, newPassword },
      {
        onError: (error) => {
          if (isApiError(error) && (error.fieldErrors.currentPassword || error.fieldErrors.newPassword)) {
            setErrors({ currentPassword: error.fieldErrors.currentPassword, newPassword: error.fieldErrors.newPassword })
            if (error.fieldErrors.currentPassword) setCurrentPassword('')
            focusFirstErrorSoon(() => formRef.current)
            return
          }
          focusWhenReady(() => formRef.current?.querySelector<HTMLElement>('button[type="submit"]'))
        },
      },
    )
  }

  const fieldErrorShown = isApiError(mutation.error) && (mutation.error.fieldErrors.currentPassword || mutation.error.fieldErrors.newPassword)
  const generalError = mutation.error && !fieldErrorShown ? getErrorMessage(mutation.error) : null

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-5">
      {/* 讓密碼管理員知道是哪個帳號 */}
      <input type="email" name="username" autoComplete="username" value={admin.email} readOnly hidden />
      <FormField label="目前密碼" required error={errors.currentPassword}>
        {(control) => (
          <input
            {...control}
            type="password"
            name="current-password"
            autoComplete="current-password"
            maxLength={256}
            value={currentPassword}
            disabled={mutation.isPending}
            onChange={(e) => {
              setCurrentPassword(e.target.value)
              if (errors.currentPassword) setErrors((prev) => ({ ...prev, currentPassword: undefined }))
            }}
            className="field"
          />
        )}
      </FormField>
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
      {generalError && <ErrorText>{generalError}</ErrorText>}
      <div>
        <button type="submit" disabled={mutation.isPending} aria-busy={mutation.isPending} className="btn btn-primary btn-sm">
          {mutation.isPending ? '變更中…' : '變更密碼'}
        </button>
      </div>
    </form>
  )
}

/** 登出所有工作階段：其他裝置立即失效，本裝置也回登入頁 */
function LogoutAllSection() {
  const [open, setOpen] = useState(false)
  const mutation = useLogoutAll()
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-outline btn-sm">
        登出所有工作階段
      </button>
      <ConfirmDialog
        open={open}
        title="登出所有工作階段？"
        description="所有裝置（包含這一台）都會立即登出，需要重新登入。適合在遺失裝置或懷疑密碼外洩時使用。"
        confirmLabel="全部登出"
        tone="danger"
        pending={mutation.isPending}
        error={mutation.error ? getErrorMessage(mutation.error) : undefined}
        onConfirm={() => mutation.mutate()}
        onCancel={() => {
          setOpen(false)
          mutation.reset()
        }}
      />
    </>
  )
}

export default function ProfilePage() {
  return (
    <>
      <AdminPageHeader title="個人設定" description="管理自己的顯示名稱、密碼與登入裝置。" />
      <Section title="基本資料">
        <DisplayNameForm />
      </Section>
      <Section title="變更密碼" description="需要輸入目前密碼。變更後，所有裝置（包含這一台）都需要以新密碼重新登入。">
        <ChangePasswordForm />
      </Section>
      <Section title="登入裝置" description="在其他電腦或手機登入過且忘了登出時，可一次登出所有工作階段。">
        <LogoutAllSection />
      </Section>
    </>
  )
}
