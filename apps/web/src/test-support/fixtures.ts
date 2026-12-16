import type { CurrentAdmin } from '../lib/auth'
import type { PublicSite } from '../lib/public-content/types'

/*
 * 元件測試共用的假資料（只供測試使用）。
 * 內容是測試用的固定值，不是宮方的正式資料。
 */

/** 官網共用資料：ContactFallback 等元件需要的電話與 LINE */
export const testSite: PublicSite = {
  info: {
    templeName: '測試宮・測試道室',
    shortName: '測試宮',
    subName: '測試道室',
    phoneDisplay: '02-2345-6789',
    phoneHref: 'tel:+886223456789',
    lineUrl: 'https://line.me/R/ti/p/@test-temple',
    instagramAccounts: [],
    facebookAccounts: [],
    address: '台北市測試區測試路1號',
    addressLine1: '台北市測試區',
    addressLine2: '測試路1號',
    floor: null,
    mapQuery: '台北市測試區測試路1號',
    mapsEmbedUrl: 'https://maps.example.test/embed',
    mapsDirectionsUrl: 'https://maps.example.test/dir',
    mrt: null,
    parking: null,
    openingHours: null,
  },
  temple: { principles: [], lineage: null, mainDeity: null },
  seo: { siteTitle: '測試宮', description: '測試用網站', ogImage: null },
  headerTheme: { preset: 'PAPER', customColor: null },
}

export const supervisorAdmin: CurrentAdmin = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'supervisor@example.test',
  displayName: '主管甲',
  role: 'SUPERVISOR',
}

export const generalAdmin: CurrentAdmin = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'admin@example.test',
  displayName: '管理員乙',
  role: 'ADMIN',
}

/** 可以由測試控制何時完成的 Promise */
export interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** JSON 回應（fetch 替身使用） */
export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

/** API 的錯誤格式：{ error: { code, message, fieldErrors } } */
export function apiErrorResponse(status: number, code: string, message: string, fieldErrors?: Record<string, string[]>): Response {
  return jsonResponse({ error: { code, message, ...(fieldErrors ? { fieldErrors } : {}), requestId: 'req-test' } }, status)
}
