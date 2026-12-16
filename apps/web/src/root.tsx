import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useLocation,
  useRouteLoaderData,
  type ShouldRevalidateFunctionArgs,
} from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import type { Route } from './+types/root'
import { getAppOrigin } from './lib/env.server'
import { taipeiToday } from './lib/date'
import { PUBLIC_PAGE_HEADERS } from './lib/http'
import { fetchPublicSite } from './lib/public-content/api.server'
import { createQueryClient } from './lib/query/client'
import { isNotFoundError, loadOrThrow } from './lib/routeErrors'
import { SITE_COLORS, headerThemeColor } from './lib/headerTheme'
import { buildPlaceOfWorshipJsonLd, errorMeta, findRootData, isRootLoaderData, siteTitleOf, toDescription, type RootLoaderData } from './lib/seo'
import Footer from './components/layout/Footer'
import Header from './components/layout/Header'
import RouteErrorContent from './components/ui/RouteErrorContent'
import Seal from './components/ui/Seal'
import './index.css'

/*
 * Google Fonts（Noto Sans TC／Noto Serif TC）只載入實際用到的字重：
 * - Sans 400：內文；500：按鈕、連結、font-medium；600：font-semibold 與長文粗體（strong 為 font-semibold）。
 * - Serif 500：font-medium，以及未指定字重的襯線字（沒有 400 時取最接近的 500，與先前顯示一致）；600：標題、印章、font-semibold。
 * 全站沒有使用 700（font-bold），因此不載入。
 */
const FONT_STYLESHEET =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;600&family=Noto+Serif+TC:wght@500;600&display=swap'

/**
 * 字型 CSS 不擋首次繪製：先以 media="print" 下載（不阻擋繪製），載入完成才切成 all；
 * 下載期間以 --font-sans／--font-serif 後面的系統中文字型顯示，字型檔到了再替換（display=swap）。
 * 切換由緊接在 link 後面的行內 script 處理（hydration 前就生效）；停用 JS 時由 noscript 直接載入。
 */
const FONT_LINK_ID = 'site-fonts'
const FONT_SWAP_SCRIPT = `(function(){var l=document.getElementById('${FONT_LINK_ID}');if(!l)return;var on=function(){l.media='all'};if(l.sheet)on();else l.addEventListener('load',on)})()`

export const links: Route.LinksFunction = () => [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }]

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/admin.')
}

/** 網址帶 token 的頁面（重設密碼、接受邀請）不可載入第三方資源，避免 token 經 Referer 外流 */
const TOKEN_PAGE_PATHS = new Set(['/admin/reset-password', '/admin/accept-invite'])

function isTokenPage(pathname: string): boolean {
  return TOKEN_PAGE_PATHS.has(pathname.replace(/\/+$/, ''))
}

/** Google Fonts；在 Layout 依路徑輸出，token 頁略過（改用系統字型） */
function FontLinks() {
  const linkRef = useRef<HTMLLinkElement>(null)

  // 在瀏覽器端才掛上的情況（例如從 token 頁換到其他頁）行內 script 不會執行，由這裡補做切換
  useEffect(() => {
    const link = linkRef.current
    if (!link || link.media === 'all') return
    const apply = () => {
      link.media = 'all'
    }
    if (link.sheet) {
      apply()
      return
    }
    link.addEventListener('load', apply)
    return () => link.removeEventListener('load', apply)
  }, [])

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      {/* media 會在載入後由 script 改成 all，hydration 時屬性不同是預期的 */}
      <link ref={linkRef} id={FONT_LINK_ID} rel="stylesheet" href={FONT_STYLESHEET} media="print" suppressHydrationWarning />
      <script dangerouslySetInnerHTML={{ __html: FONT_SWAP_SCRIPT }} />
      <noscript>
        <link rel="stylesheet" href={FONT_STYLESHEET} />
      </noscript>
    </>
  )
}

/**
 * 全站共用的伺服器資料：對外網址（canonical 用）、產生頁面時台北的今天，
 * 以及官網共用的已發布資料（宮名、聯絡資訊、預設 SEO；GET /api/v1/public/site）。
 * 後台頁面不需要官網資料，不呼叫公開 API，API 異常時後台仍可登入處理。
 */
export async function loader({ request }: Route.LoaderArgs): Promise<RootLoaderData> {
  const appOrigin = getAppOrigin()
  const today = taipeiToday()
  if (isAdminPath(new URL(request.url).pathname)) return { appOrigin, today, site: null }
  const site = await loadOrThrow(() => fetchPublicSite())
  return { appOrigin, today, site }
}

/**
 * 官網資料在一次瀏覽中沿用（發布後下一次整頁請求即讀到新版本）；
 * 只有從後台換到官網時需要補取官網資料。
 */
export function shouldRevalidate({ currentUrl, nextUrl }: ShouldRevalidateFunctionArgs) {
  return isAdminPath(currentUrl.pathname) && !isAdminPath(nextUrl.pathname)
}

export function headers() {
  return PUBLIC_PAGE_HEADERS
}

/** 預設 meta；各頁自行輸出完整 meta。錯誤時（含 404）不輸出 canonical 並加 noindex */
export function meta({ error, matches }: Route.MetaArgs) {
  if (error) return errorMeta(isNotFoundError(error) ? 'notFound' : 'unavailable', matches)
  const site = findRootData(matches)?.site ?? null
  const description = toDescription(site?.seo.description)
  return [{ title: siteTitleOf(site) }, ...(description ? [{ name: 'description', content: description }] : [])]
}

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const rootData = useRouteLoaderData('root')
  const isAdmin = isAdminPath(pathname)
  const root = isRootLoaderData(rootData) ? rootData : null

  return (
    <html lang="zh-Hant-TW">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        {/* 手機瀏覽器網址列顏色跟著頂端列；後台與錯誤畫面維持米白 */}
        <meta name="theme-color" content={isAdmin ? SITE_COLORS.paper : headerThemeColor(root?.site?.headerTheme)} />
        <Meta />
        {!isTokenPage(pathname) && <FontLinks />}
        <Links />
        {!isAdmin && root?.site && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: buildPlaceOfWorshipJsonLd(root.site, root.appOrigin) }}
          />
        )}
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

export default function App() {
  // 每個瀏覽器分頁（SSR 時是每個請求）各自一個 QueryClient，不在伺服器共用使用者資料
  const [queryClient] = useState(createQueryClient)
  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  )
}

/**
 * 最外層錯誤邊界：處理 root loader 失敗（公開 API 無法連線時回 503）與後台外殼未攔下的錯誤。
 * 狀態碼由伺服器決定（404 回 404、其他錯誤回 5xx），這裡只負責可理解的畫面。
 */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const { pathname } = useLocation()
  const rootData = useRouteLoaderData('root')
  const site = isRootLoaderData(rootData) ? rootData.site : null

  if (isAdminPath(pathname)) {
    const notFound = isNotFoundError(error)
    return (
      <main className="wrap py-24">
        <meta name="robots" content="noindex, nofollow" />
        <h1 className="text-[clamp(1.75rem,4vw,2.5rem)] tracking-[0.08em]">{notFound ? '找不到這個頁面' : '後台暫時無法使用'}</h1>
        <p className="mt-4 max-w-[36em] text-ink-soft">
          {notFound
            ? '網址可能有誤，或頁面已經移除。'
            : `系統暫時發生問題，請稍後重新整理再試。${isRouteErrorResponse(error) ? `（狀態碼 ${error.status}）` : ''}`}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" onClick={() => window.location.reload()} className="btn btn-primary btn-sm">
            重新整理
          </button>
          <Link to="/admin" className="btn btn-outline btn-sm">
            回到工作總覽
          </Link>
        </div>
      </main>
    )
  }

  // 官網資料取不到（API 失效）時不顯示頁首頁尾，避免出現過期或空白的聯絡資訊
  if (!site) {
    return (
      <>
        <header className="border-b border-line">
          <div className="wrap flex h-16 items-center lg:h-20">
            <Link to="/" aria-label="回到首頁">
              <Seal className="size-10 p-1 text-[0.8125rem]" />
            </Link>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="outline-none">
          <RouteErrorContent error={error} />
        </main>
      </>
    )
  }

  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} className="outline-none">
        <RouteErrorContent error={error} />
      </main>
      <Footer />
    </>
  )
}
