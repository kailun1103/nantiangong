import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../lib/api/errors'
import { loader } from './SitemapRoute'

/* /sitemap.xml 的 loader：只列打得開的已發布網址；站台未初始化或 API 失敗時回 503 */

const api = vi.hoisted(() => ({
  fetchPublicSite: vi.fn(),
  fetchServices: vi.fn(),
  fetchEvents: vi.fn(),
}))

vi.mock('../lib/public-content/api.server', () => api)

const ORIGIN = 'https://temple.example'

beforeEach(() => {
  vi.stubEnv('APP_ORIGIN', ORIGIN)
  // 失敗時 loader 會記錄原因；測試不需要輸出
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  api.fetchPublicSite.mockResolvedValue({})
  api.fetchServices.mockResolvedValue([{ slug: 'mingpan' }])
  api.fetchEvents.mockResolvedValue({
    upcoming: [
      { slug: 'winter-ritual', isDemo: false },
      { slug: 'demo-qifu', isDemo: true },
    ],
    past: [{ slug: 'autumn-ritual', isDemo: false }],
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('sitemap loader', () => {
  it('列出固定公開頁、已發布服務與非示範活動（含過去活動），網址用 APP_ORIGIN', async () => {
    const res = await loader()
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('application/xml')
    const xml = await res.text()
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs).toEqual([
      `${ORIGIN}/`,
      `${ORIGIN}/about`,
      `${ORIGIN}/services`,
      `${ORIGIN}/events`,
      `${ORIGIN}/appointment`,
      `${ORIGIN}/contact`,
      `${ORIGIN}/privacy`,
      `${ORIGIN}/services/mingpan`,
      `${ORIGIN}/events/winter-ritual`,
      `${ORIGIN}/events/autumn-ritual`,
    ])
  })

  it('網站資料尚未發布（站台未初始化）時回 503，不列出打不開的固定頁', async () => {
    api.fetchPublicSite.mockRejectedValue(new ApiError({ status: 503, code: 'SITE_NOT_READY', message: '網站尚未設定' }))
    const res = await loader()
    expect(res.status).toBe(503)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.text()).not.toContain('<urlset')
  })

  it('API 無法連線時回 503，不輸出缺漏的 sitemap', async () => {
    api.fetchServices.mockRejectedValue(new NetworkError(new Error('ECONNREFUSED')))
    const res = await loader()
    expect(res.status).toBe(503)
    expect(res.headers.get('Retry-After')).toBe('60')
  })
})
