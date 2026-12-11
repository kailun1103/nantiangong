import type { MetaDescriptor } from 'react-router'
import { pickOgImage, type PublicImage } from './public-content/image'
import type { PublicSite } from './public-content/types'

/*
 * 頁面 meta 的共用組裝：title、description、canonical、Open Graph 與宮廟結構化資料。
 * 宮名、預設描述、分享圖都來自 root loader 取得的已發布網站資料；
 * canonical／og:url 用 APP_ORIGIN，伺服器輸出的 HTML 即含完整分享資訊，不硬寫網址或宮名。
 */

export const ADMIN_TITLE = '南天宮後台'

/** description 建議長度上限（搜尋結果約顯示 80–120 個中文字） */
const DESCRIPTION_MAX_LENGTH = 120

/** root loader 回傳的資料；meta 只能透過 matches 取得 */
export interface RootLoaderData {
  appOrigin: string
  /** 伺服器產生頁面時台北的今天，首屏與 hydration 共用 */
  today: string
  /** 已發布的網站共用資料；後台頁面不讀取（為 null） */
  site: PublicSite | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** root loader 資料的形狀檢查（資料由本站 loader 產生，只確認結構以取得型別） */
export function isRootLoaderData(value: unknown): value is RootLoaderData {
  return (
    isRecord(value) &&
    typeof value.appOrigin === 'string' &&
    typeof value.today === 'string' &&
    (value.site === null || (isRecord(value.site) && isRecord(value.site.info) && isRecord(value.site.seo) && isRecord(value.site.temple)))
  )
}

/** meta 參數中的 matches；只需要 id 與 loaderData */
type MetaMatchLike = { id: string; loaderData?: unknown } | undefined

export function findRootData(matches: ReadonlyArray<MetaMatchLike>): RootLoaderData | undefined {
  const root = matches.find((match) => match?.id === 'root')
  return isRootLoaderData(root?.loaderData) ? root.loaderData : undefined
}

/** 去掉結尾斜線（首頁除外），同一頁只有一個 canonical */
function normalizePathname(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
}

export function buildCanonicalUrl(appOrigin: string, pathname: string): string {
  return new URL(normalizePathname(pathname), appOrigin).href
}

/** 把長文字整理成 description：合併空白、超過上限時在字數內截斷並加刪節號 */
export function toDescription(text: string | null | undefined, maxLength = DESCRIPTION_MAX_LENGTH): string | null {
  if (!text) return null
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (!normalized) return null
  const chars = Array.from(normalized)
  return chars.length > maxLength ? `${chars.slice(0, maxLength - 1).join('')}…` : normalized
}

/** 網站完整標題（首頁 title）；沒有已發布資料時使用宮名 */
export function siteTitleOf(site: PublicSite | null | undefined): string {
  return site?.seo.siteTitle || site?.info.templeName || ''
}

interface PageMetaInput {
  /** 頁面名稱；首頁不傳，使用網站完整標題 */
  title?: string | null
  /** 頁面描述；未提供時使用網站預設描述 */
  description?: string | null
  /** 分享圖；未提供時使用網站預設分享圖 */
  image?: PublicImage | null
  /** 目前網址的 pathname（canonical 會去掉查詢字串） */
  pathname: string
  matches: ReadonlyArray<MetaMatchLike>
  /** 404 等不應被索引的頁面：不輸出 canonical，並加 noindex */
  noindex?: boolean
  /** og:type；詳細頁可用 article */
  type?: 'website' | 'article'
}

export function pageMeta({ title, description, image, pathname, matches, noindex = false, type = 'website' }: PageMetaInput): MetaDescriptor[] {
  const root = findRootData(matches)
  const site = root?.site ?? null
  const siteName = site?.info.templeName ?? ''
  const siteTitle = siteTitleOf(site)
  const fullTitle = title ? (siteName ? `${title}｜${siteName}` : title) : siteTitle
  const finalDescription = toDescription(description) ?? toDescription(site?.seo.description) ?? ''

  const descriptors: MetaDescriptor[] = [{ title: fullTitle }]
  if (finalDescription) descriptors.push({ name: 'description', content: finalDescription })
  descriptors.push(
    { property: 'og:type', content: type },
    { property: 'og:locale', content: 'zh_TW' },
    { property: 'og:title', content: fullTitle },
  )
  if (siteName) descriptors.push({ property: 'og:site_name', content: siteName })
  if (finalDescription) descriptors.push({ property: 'og:description', content: finalDescription })

  if (noindex) {
    descriptors.push({ name: 'robots', content: 'noindex' })
    return descriptors
  }
  if (!root) return descriptors

  const url = buildCanonicalUrl(root.appOrigin, pathname)
  descriptors.push({ property: 'og:url', content: url }, { tagName: 'link', rel: 'canonical', href: url })

  const og = pickOgImage(image ?? site?.seo.ogImage ?? null)
  if (og) {
    descriptors.push({ property: 'og:image', content: new URL(og.path, root.appOrigin).href })
    if (og.width > 0 && og.height > 0) {
      descriptors.push({ property: 'og:image:width', content: String(og.width) }, { property: 'og:image:height', content: String(og.height) })
    }
    if (og.alt) descriptors.push({ property: 'og:image:alt', content: og.alt })
    descriptors.push({ name: 'twitter:card', content: 'summary_large_image' })
  }
  return descriptors
}

/** 錯誤頁（404、暫時失敗）的 meta：不輸出 canonical 並加 noindex */
export function errorMeta(kind: 'notFound' | 'unavailable', matches: ReadonlyArray<MetaMatchLike>): MetaDescriptor[] {
  const siteName = findRootData(matches)?.site?.info.templeName
  const title = kind === 'notFound' ? '找不到頁面' : '暫時無法顯示'
  return [{ title: siteName ? `${title}｜${siteName}` : title }, { name: 'robots', content: 'noindex' }]
}

/** 後台頁標題；noindex 由後台外殼統一輸出，子頁覆寫 meta 也不會遺失 */
export function adminMeta(title?: string): MetaDescriptor[] {
  return [{ title: title ? `${title}｜${ADMIN_TITLE}` : ADMIN_TITLE }]
}

/** 撥號連結轉成結構化資料使用的國際格式電話（tel:+886965393245 → +886965393245） */
function telephoneOf(phoneHref: string): string | undefined {
  const value = phoneHref.replace(/^tel:/i, '').trim()
  return /^\+?[0-9-]{6,20}$/.test(value) ? value : undefined
}

/** 宮廟的 schema.org 結構化資料；全部由已發布的網站資料衍生 */
export function buildPlaceOfWorshipJsonLd(site: PublicSite, appOrigin?: string): string {
  const { info } = site
  const og = pickOgImage(site.seo.ogImage)
  const data = {
    '@context': 'https://schema.org',
    '@type': 'PlaceOfWorship',
    name: info.templeName,
    ...(appOrigin ? { url: buildCanonicalUrl(appOrigin, '/') } : {}),
    ...(site.seo.description ? { description: site.seo.description } : {}),
    ...(og && appOrigin ? { image: new URL(og.path, appOrigin).href } : {}),
    ...(telephoneOf(info.phoneHref) ? { telephone: telephoneOf(info.phoneHref) } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress: `${info.addressLine2}${info.floor ?? ''}`,
      addressLocality: info.addressLine1,
      addressCountry: 'TW',
    },
    hasMap: info.mapsDirectionsUrl,
    // 開放時間為自由文字，不符合 schema.org openingHours 格式，不輸出
    sameAs: [info.lineUrl, ...[...info.instagramAccounts, ...info.facebookAccounts].map((account) => account.url)].filter((url) => url !== ''),
  }
  // 放進 <script> 時避免 </script> 等字元提前結束標籤
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
