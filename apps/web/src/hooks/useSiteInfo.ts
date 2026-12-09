import { createContext, useContext } from 'react'
import { useRouteLoaderData } from 'react-router'
import { isRootLoaderData } from '../lib/seo'
import type { PublicSite, SiteInfo } from '../lib/public-content/types'

export type { PublicSite, SiteInfo } from '../lib/public-content/types'

/*
 * 已發布的宮廟與聯絡資訊（宮名、電話、tel 連結、LINE、地址、地圖、交通）。
 * 資料由 root loader 向公開 API（GET /api/v1/public/site）取得，SSR 與 hydration 使用同一份；
 * 後台發布新的網站設定後，下一次頁面請求即是新值，元件不保留任何硬編碼。
 *
 * 草稿預覽頁會用 PublicSiteOverrideContext 換成草稿組成的資料，官網元件不需另外處理。
 */

/** 預覽時覆寫全站資料（例如預覽網站設定草稿）；一般頁面不提供 */
export const PublicSiteOverrideContext = createContext<PublicSite | null>(null)

/** 取得全站已發布資料；不在官網頁面內（root 沒有網站資料）時回 null，供錯誤畫面使用 */
export function useOptionalPublicSite(): PublicSite | null {
  const override = useContext(PublicSiteOverrideContext)
  const rootData = useRouteLoaderData('root')
  if (override) return override
  return isRootLoaderData(rootData) ? rootData.site : null
}

/** 全站已發布資料（宮廟共用事實、聯絡資訊、預設 SEO） */
export function usePublicSite(): PublicSite {
  const site = useOptionalPublicSite()
  if (!site) throw new Error('找不到網站資訊：usePublicSite／useSiteInfo 只能在官網頁面或草稿預覽中使用')
  return site
}

/**
 * 宮名與聯絡資訊。用法：
 *   const site = useSiteInfo()
 *   <a href={site.phoneHref}>{site.phoneDisplay}</a>
 *   <a href={site.lineUrl} target="_blank" rel="noopener noreferrer">LINE</a>
 */
export function useSiteInfo(): SiteInfo {
  return usePublicSite().info
}
