import FormField from '../ui/FormField'
import { PASSWORD_MAX_LENGTH, PASSWORD_RULE_TEXT, type NewPasswordErrors } from './labels'

interface Props {
  newPassword: string
  confirmPassword: string
  onNewPasswordChange: (value: string) => void
  onConfirmPasswordChange: (value: string) => void
  errors: NewPasswordErrors
  disabled?: boolean
}

/** 新密碼＋確認新密碼（autocomplete=new-password，密碼管理員可產生並儲存） */
export default function PasswordFields({
  newPassword,
  confirmPassword,
  onNewPasswordChange,
  onConfirmPasswordChange,
  errors,
  disabled = false,
}: Props) {
  return (
    <>
      <FormField label="新密碼" required description={PASSWORD_RULE_TEXT} error={errors.newPassword}>
        {(control) => (
          <input
            {...control}
            type="password"
            name="new-password"
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
            value={newPassword}
            disabled={disabled}
            onChange={(e) => onNewPasswordChange(e.target.value)}
            className="field"
          />
        )}
      </FormField>
      <FormField label="確認新密碼" required error={errors.confirmPassword}>
        {(control) => (
          <input
            {...control}
            type="password"
            name="confirm-password"
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
            value={confirmPassword}
            disabled={disabled}
            onChange={(e) => onConfirmPasswordChange(e.target.value)}
            className="field"
          />
        )}
      </FormField>
    </>
  )
}
