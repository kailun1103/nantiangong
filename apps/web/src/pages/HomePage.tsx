import type { Route } from './+types/HomePage'
import { fetchHomePageData } from '../lib/public-content/api.server'
import { loadOrThrow } from '../lib/routeErrors'
import { pageMeta } from '../lib/seo'
import HomeSections from '../components/home/HomeSections'

/**
 * 首頁：首頁設定（區塊顯示與順序、主視覺、標語）、精選服務／道長與近期法會，全部讀已發布資料。
 * 近期法會由 API 依台北現在時間判斷，SSR 與 hydration 使用同一份結果。
 */
export function loader() {
  return loadOrThrow(() => fetchHomePageData())
}

export function meta({ loaderData, location, matches }: Route.MetaArgs) {
  const seo = loaderData?.home.seo
  return pageMeta({
    title: seo?.title ?? undefined,
    description: seo?.description,
    image: seo?.ogImage ?? loaderData?.home.heroImage,
    pathname: location.pathname,
    matches,
  })
}

export default function HomePage({ loaderData }: Route.ComponentProps) {
  return <HomeSections {...loaderData} />
}
