import { getAppOrigin } from '../lib/env.server'
import { buildCanonicalUrl } from '../lib/seo'

/** /robots.txt：擋下後台（含預覽與單次憑證頁）與 API，並指向 sitemap */
export function loader() {
  const body = [
    'User-agent: *',
    'Disallow: /admin',
    'Disallow: /api/',
    '',
    `Sitemap: ${buildCanonicalUrl(getAppOrigin(), '/sitemap.xml')}`,
    '',
  ].join('\n')
  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
