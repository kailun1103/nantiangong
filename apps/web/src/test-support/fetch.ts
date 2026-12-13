import { vi, type Mock } from 'vitest'

/*
 * fetch 替身：以 vi.stubGlobal 取代全域 fetch，記錄每一個請求（複本，可再讀 body）。
 * 測試結束請呼叫 vi.unstubAllGlobals() 還原。
 */

export type FetchHandler = (request: Request, url: URL) => Response | Promise<Response>

export interface FetchStub {
  mock: Mock<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>
  /** 依送出順序記錄的請求 */
  requests: Request[]
  /** 符合方法與路徑（不含查詢字串）的請求 */
  find: (method: string, pathname: string) => Request[]
}

export function stubFetch(handler: FetchHandler): FetchStub {
  const requests: Request[] = []
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init)
    requests.push(request.clone())
    return handler(request, new URL(request.url))
  })
  vi.stubGlobal('fetch', mock)
  return {
    mock,
    requests,
    find: (method, pathname) => requests.filter((r) => r.method === method.toUpperCase() && new URL(r.url).pathname === pathname),
  }
}
