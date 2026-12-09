import type { Route } from './+types/AboutPage'
import { fetchAboutPageData } from '../lib/public-content/api.server'
import { loadOrThrow } from '../lib/routeErrors'
import { pageMeta } from '../lib/seo'
import AboutView from '../components/ui/AboutView'

/** 關於本宮：宮廟沿革、主祀／陪祀／護法神明與道長，全部讀已發布資料 */
export function loader() {
  return loadOrThrow(() => fetchAboutPageData())
}

export function meta({ loaderData, location, matches }: Route.MetaArgs) {
  return pageMeta({
    title: loaderData?.temple.seo.title ?? '關於本宮',
    description: loaderData?.temple.seo.description ?? loaderData?.description,
    image: loaderData?.temple.seo.ogImage ?? loaderData?.temple.image,
    pathname: location.pathname,
    matches,
  })
}

export default function AboutPage({ loaderData }: Route.ComponentProps) {
  return <AboutView {...loaderData} />
}
