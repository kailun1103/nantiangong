import { data } from 'react-router'
import type { Route } from './+types/NotFoundPage'
import { pageMeta } from '../lib/seo'
import NotFoundContent from '../components/ui/NotFoundContent'

/** 未知網址：畫面沿用官網外框，回應狀態碼為 404 */
export function loader() {
  return data(null, { status: 404 })
}

export function meta({ location, matches }: Route.MetaArgs) {
  return pageMeta({ title: '找不到頁面', pathname: location.pathname, matches, noindex: true })
}

export default function NotFoundPage() {
  return (
    <NotFoundContent
      title="找不到這個頁面"
      text="網址可能有誤，或頁面已經移除。可以從服務項目或聯絡交通繼續瀏覽。"
      backTo="/services"
      backLabel="查看服務項目"
    />
  )
}
