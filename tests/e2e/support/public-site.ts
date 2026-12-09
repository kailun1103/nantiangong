import type { APIRequestContext } from '@playwright/test'

/*
 * 匿名讀取官網 SSR HTML（不執行 JS），用來驗證「伺服器輸出本身」已是最新公開內容：
 * 文字、<title>、meta（description、og:*）、canonical、JSON-LD 與 sitemap。
 * 傳入未登入的 request（Playwright 的 request fixture），不要用已登入的 context.request。
 */

export interface PublicPage {
  status: number
  html: string
  /** <title> 內文（已解 HTML entity） */
  title: string
  /** <body> 之後的 HTML（已解 entity），用來確認文字是伺服器輸出的 */
  body: string
}

export async function fetchPublicPage(request: APIRequestContext, pathname: string): Promise<PublicPage> {
  const response = await request.get(pathname, { headers: { Accept: 'text/html' }, maxRedirects: 0 })
  const html = await response.text()
  const title = decodeEntities(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim()
  const bodyStart = html.search(/<body[\s>]/i)
  return { status: response.status(), html, title, body: decodeEntities(bodyStart >= 0 ? html.slice(bodyStart) : '') }
}

function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>()
  for (const match of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    const name = match[1]
    if (name) attributes.set(name.toLowerCase(), decodeEntities(match[3] ?? match[4] ?? ''))
  }
  return attributes
}

/** meta 的 content；key 比對 name 或 property（例：description、og:title、og:image） */
export function metaContent(html: string, key: string): string | undefined {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = parseAttributes(tag)
    if (attributes.get('name') === key || attributes.get('property') === key) return attributes.get('content')
  }
  return undefined
}

export function canonicalHref(html: string): string | undefined {
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = parseAttributes(tag)
    if (attributes.get('rel') === 'canonical') return attributes.get('href')
  }
  return undefined
}

/** 所有 application/ld+json 區塊（解析失敗的略過） */
export function jsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = []
  for (const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      blocks.push(JSON.parse(match[1] ?? '') as unknown)
    } catch {
      // 格式錯誤的區塊不列入；需要時由測試另外斷言數量
    }
  }
  return blocks
}

/** sitemap.xml 中所有網址的 pathname */
export async function sitemapPaths(request: APIRequestContext): Promise<string[]> {
  const response = await request.get('/sitemap.xml')
  if (response.status() !== 200) throw new Error(`/sitemap.xml 回應 ${response.status()}`)
  const xml = await response.text()
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => decodeURIComponent(new URL(decodeEntities(match[1] ?? '')).pathname))
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')
}
