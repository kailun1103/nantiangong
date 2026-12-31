import type { Route } from './+types/AboutPage'
import scrollTall from '../assets/about-scroll-tall.webp'
import scrollWide from '../assets/about-scroll-wide.webp'
import { fetchAboutPageData } from '../lib/public-content/api.server'
import { loadOrThrow } from '../lib/routeErrors'
import { pageMeta } from '../lib/seo'
import AboutView from '../components/ui/AboutView'

/** 關於本宮：最上方的卷軸文案固定（data/whyVisit），主祀／陪祀／護法神明、道長與沿革讀已發布資料 */
export function loader() {
  return loadOrThrow(() => fetchAboutPageData())
}

/** 卷軸底圖寫在 CSS 裡，瀏覽器較晚才發現；先載入，展開動畫開始時圖就在。只載入目前寬度用的那張（斷點同 .scroll） */
export const links: Route.LinksFunction = () => [
  { rel: 'preload', as: 'image', type: 'image/webp', href: scrollWide, media: '(min-width: 1024px)' },
  { rel: 'preload', as: 'image', type: 'image/webp', href: scrollTall, media: '(max-width: 1023.98px)' },
]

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
