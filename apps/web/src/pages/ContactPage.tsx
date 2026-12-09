import type { Route } from './+types/ContactPage'
import { findRootData, pageMeta } from '../lib/seo'
import ContactView from '../components/ui/ContactView'

/** 聯絡資訊全部來自 root loader 的已發布網站設定，description 也由同一份資料衍生 */
export function meta({ location, matches }: Route.MetaArgs) {
  const info = findRootData(matches)?.site?.info
  const parts = info ? [`${info.templeName}位於${info.address}`, info.mrt, `電話 ${info.phoneDisplay}`] : []
  return pageMeta({
    title: '聯絡交通',
    description: parts.length ? `${parts.filter(Boolean).join('，')}。` : undefined,
    pathname: location.pathname,
    matches,
  })
}

export default function ContactPage() {
  return <ContactView />
}
