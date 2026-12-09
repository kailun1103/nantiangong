import type { Route } from './+types/EventDetailPage'
import { fetchEvent } from '../lib/public-content/api.server'
import { loadOrThrow } from '../lib/routeErrors'
import { pageMeta } from '../lib/seo'
import EventDetailView from '../components/ui/EventDetailView'
import RouteErrorContent from '../components/ui/RouteErrorContent'

/** 已發布法會；未知、未發布或下架由 API 回 404。過去的法會仍公開作紀錄 */
export function loader({ params }: Route.LoaderArgs) {
  return loadOrThrow(async () => ({ event: await fetchEvent(params.slug) }))
}

export function meta({ loaderData, location, matches }: Route.MetaArgs) {
  if (!loaderData) return pageMeta({ title: '找不到法會', pathname: location.pathname, matches, noindex: true })
  const { event } = loaderData
  return pageMeta({
    title: event.seo.title ?? event.title,
    description: event.seo.description ?? event.summary,
    image: event.seo.ogImage ?? event.cover,
    type: 'article',
    pathname: location.pathname,
    matches,
    // 示範活動只供本機展示，不列入 sitemap，也不讓搜尋引擎索引
    noindex: event.isDemo,
  })
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <RouteErrorContent
      error={error}
      notFound={{
        title: '找不到這場法會',
        text: '這場法會可能已下架，請回到法會活動查看最新消息。',
        backTo: '/events',
        backLabel: '回到法會活動',
      }}
    />
  )
}

export default function EventDetailPage({ loaderData }: Route.ComponentProps) {
  return <EventDetailView event={loaderData.event} />
}
