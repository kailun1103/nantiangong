import type { Route } from './+types/ServiceDetailPage'
import { fetchService, fetchServices } from '../lib/public-content/api.server'
import { loadOrThrow } from '../lib/routeErrors'
import { pageMeta } from '../lib/seo'
import RouteErrorContent from '../components/ui/RouteErrorContent'
import ServiceDetailView from '../components/ui/ServiceDetailView'

/** 已發布服務；未知、未發布或下架的 slug 由 API 回 404，這裡轉成真正的 404 */
export function loader({ params }: Route.LoaderArgs) {
  return loadOrThrow(async () => {
    const [service, services] = await Promise.all([fetchService(params.slug), fetchServices()])
    return { service, others: services.filter((s) => s.slug !== service.slug) }
  })
}

export function meta({ loaderData, location, matches }: Route.MetaArgs) {
  if (!loaderData) return pageMeta({ title: '找不到服務', pathname: location.pathname, matches, noindex: true })
  const { service } = loaderData
  return pageMeta({
    title: service.seo.title ?? service.name,
    description: service.seo.description ?? `${service.name}：${service.tagline}服務內容與費用請洽本宮。`,
    image: service.seo.ogImage ?? service.image,
    pathname: location.pathname,
    matches,
  })
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <RouteErrorContent
      error={error}
      notFound={{
        title: '找不到這項服務',
        text: '這個網址沒有對應的服務，請回到服務項目重新選擇。',
        backTo: '/services',
        backLabel: '回到服務項目',
      }}
    />
  )
}

export default function ServiceDetailPage({ loaderData }: Route.ComponentProps) {
  return <ServiceDetailView service={loaderData.service} others={loaderData.others} />
}
