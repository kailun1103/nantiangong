import type { Route } from './+types/ResetPasswordPage'
import TokenPasswordForm from '../../../components/admin/accounts/TokenPasswordForm'
import { tokenPageHeaders } from '../../../components/admin/accounts/tokenPageHeaders'
import { adminMeta } from '../../../lib/seo'

export function meta() {
  return adminMeta('重設密碼')
}

/** 沿用後台 no-store／noindex，並禁止 Referer 帶出網址 */
export function headers({ parentHeaders }: Route.HeadersArgs) {
  return tokenPageHeaders(parentHeaders)
}

/** /admin/reset-password#token=…：token 只在瀏覽器讀取，以 POST 送出 */
export default function ResetPasswordPage() {
  return <TokenPasswordForm kind="reset" />
}
