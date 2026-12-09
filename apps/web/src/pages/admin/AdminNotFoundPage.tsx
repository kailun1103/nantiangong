import { data } from 'react-router'
import { adminMeta } from '../../lib/seo'
import NotFoundState from '../../components/admin/ui/NotFoundState'

/** /admin 下未知網址：沿用後台外框，回 404 */
export function loader() {
  return data(null, { status: 404 })
}

export function meta() {
  return adminMeta('找不到頁面')
}

export default function AdminNotFoundPage() {
  return <NotFoundState headingLevel="h1" title="找不到這個頁面" message="網址可能有誤，或頁面已經移除。" />
}
