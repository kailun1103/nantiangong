import { useLocation, useParams } from 'react-router'
import type { Route } from './+types/ContentRevisionsPage'
import { adminMeta } from '../../../lib/seo'
import NotFoundState from '../../../components/admin/ui/NotFoundState'
import RevisionsScreen from '../../../components/admin/content/RevisionsScreen'
import { API_KIND_OF, CONTENT_KIND_LABELS, anyContentKindFromPath, isSingletonKind } from './kinds'

/* 版本紀錄：多筆內容 /admin/content/<kind>/:id/revisions；單筆內容 /admin/content/<kind>/revisions */

function titleFor(pathname: string): string {
  const kind = anyContentKindFromPath(pathname)
  return kind ? `${CONTENT_KIND_LABELS[kind]}版本紀錄` : '內容版本紀錄'
}

export function meta({ location }: Route.MetaArgs) {
  return adminMeta(titleFor(location.pathname))
}

export default function ContentRevisionsPage() {
  const { pathname } = useLocation()
  const params = useParams()
  const kind = anyContentKindFromPath(pathname)
  const id = kind && isSingletonKind(kind) ? 'singleton' : params.id
  if (!kind || !id) return <NotFoundState backTo="/admin" backLabel="回到後台首頁" />
  return <RevisionsScreen key={`${kind}-${id}`} apiKind={API_KIND_OF[kind]} id={id} />
}
