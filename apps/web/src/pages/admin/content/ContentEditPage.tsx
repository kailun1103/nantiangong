import { useLocation, useParams } from 'react-router'
import type { Route } from './+types/ContentEditPage'
import { adminMeta } from '../../../lib/seo'
import NotFoundState from '../../../components/admin/ui/NotFoundState'
import ContentEntryScreen from '../../../components/admin/content/ContentEntryScreen'
import { API_KIND_OF, CONTENT_KIND_LABELS, contentKindFromPath, listPath } from './kinds'
import { readListSearch } from './navigation'

/* 多筆內容（活動、服務、神明、道長）的編輯頁；種類取自網址 */

function titleFor(pathname: string): string {
  const kind = contentKindFromPath(pathname)
  return kind ? `${CONTENT_KIND_LABELS[kind]}編輯` : '內容編輯'
}

export function meta({ location }: Route.MetaArgs) {
  return adminMeta(titleFor(location.pathname))
}

export default function ContentEditPage() {
  const { pathname, state } = useLocation()
  const { id } = useParams()
  const kind = contentKindFromPath(pathname)
  if (!kind || !id) return <NotFoundState backTo="/admin" backLabel="回到後台首頁" />
  const list = listPath(kind)
  const back = { to: `${list}${readListSearch(state)}`, label: `回到${CONTENT_KIND_LABELS[kind]}列表` }
  return (
    <ContentEntryScreen
      key={`${kind}-${id}`}
      apiKind={API_KIND_OF[kind]}
      id={id}
      back={back}
      notFound={{ backTo: list, backLabel: `回到${CONTENT_KIND_LABELS[kind]}列表` }}
    />
  )
}
