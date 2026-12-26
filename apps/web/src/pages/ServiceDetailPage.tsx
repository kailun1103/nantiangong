import { data, redirect } from 'react-router'
import type { Route } from './+types/ServiceDetailPage'
import { ApiError } from '../lib/api/errors'
import { fetchService, fetchServices } from '../lib/public-content/api.server'
import { movedServiceSlug } from '../lib/movedServices'
import { loadOrThrow } from '../lib/routeErrors'
import { pageMeta } from '../lib/seo'
import RouteErrorContent from '../components/ui/RouteErrorContent'
import ServiceDetailView from '../components/ui/ServiceDetailView'

/** 已發布服務；未知、未發布或下架的 slug 由 API 回 404，這裡轉成真正的 404（已併入其他服務的舊網址則轉到新頁） */
export function loader({ params }: Route.LoaderArgs) {
  return loadOrThrow(async () => {
    const movedTo = movedServiceSlug(params.slug)
    const [service, services] = await Promise.all([
      fetchService(params.slug).catch((error: unknown) => {
        if (movedTo && error instanceof ApiError && error.status === 404) return null
        throw error
      }),
      fetchServices(),
    ])
    if (!service) {
      // 新頁還沒發布時不轉址，避免轉到另一個找不到的頁面
      if (services.some((s) => s.slug === movedTo)) throw redirect(`/services/${movedTo}`, 301)
      throw data(null, { status: 404 })
    }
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
