import { getAppOrigin } from '../lib/env.server'
import { fetchEvents, fetchPublicSite, fetchServices } from '../lib/public-content/api.server'
import { buildCanonicalUrl } from '../lib/seo'

/*
 * /sitemap.xml：只列已發布、可索引的公開網址。
 * 服務與活動讀公開 API（只回已發布版本；草稿、下架、封存不會出現），過去的活動仍公開作紀錄。
 * 後台、預覽與單次憑證頁一律不列。
 * 網站資料尚未發布（站台未初始化）時各公開頁都回 503，sitemap 同樣回 503，不列出打不開的網址；
 * API 無法連線時也回 503，不輸出缺漏的 sitemap。
 */

/**
 * 固定公開頁。/appointment 在沒有開放線上預約的服務時仍正常回 200（頁面引導改用 LINE／電話），
 * 且主選單一律有連結，因此照常列出。
 */
const STATIC_PATHS = ['/', '/about', '/services', '/events', '/appointment', '/contact', '/privacy']

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

export function buildSitemapXml(origin: string, paths: string[]): string {
  const unique = Array.from(new Set(paths))
  const urls = unique.map((path) => `  <url><loc>${escapeXml(buildCanonicalUrl(origin, path))}</loc></url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}

export async function loader() {
  const origin = getAppOrigin()
  let dynamicPaths: string[]
  try {
    // 網站資料未發布時 fetchPublicSite 丟出 503（SITE_NOT_READY），與公開頁一致
    const [, services, events] = await Promise.all([fetchPublicSite(), fetchServices(), fetchEvents()])
    dynamicPaths = [
      ...services.map((service) => `/services/${encodeURIComponent(service.slug)}`),
      ...[...events.upcoming, ...events.past].filter((event) => !event.isDemo).map((event) => `/events/${encodeURIComponent(event.slug)}`),
    ]
  } catch (error) {
    console.error('[public-site] sitemap 無法取得已發布內容', error)
    return new Response('sitemap 暫時無法產生，請稍後再試。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
    })
  }

  return new Response(buildSitemapXml(origin, [...STATIC_PATHS, ...dynamicPaths]), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      // 發布後下一次請求即反映，與公開頁相同採不快取
      'Cache-Control': 'no-store',
    },
  })
}
