import { data, isRouteErrorResponse } from 'react-router'
import { ApiError, InvalidResponseError, NetworkError } from './api/errors'

/** loader 丟出的 404（data(null, { status: 404 })）或找不到路由 */
export function isNotFoundError(error: unknown): boolean {
  return isRouteErrorResponse(error) && error.status === 404
}

/** 公開頁 loader 失敗時的回應主體；只放可顯示的說明，不含內部細節 */
export interface UnavailableErrorBody {
  message: string
  requestId?: string
}

/**
 * 把公開 API 的錯誤轉成路由錯誤（loader 直接 throw 回傳值）：
 * - API 回 404（未發布、下架、不存在）→ 真正的 404；
 * - 連不上 API、API 5xx 或回應格式錯誤 → 503，畫面顯示暫時失敗，不偽裝成「沒有資料」；
 * - 其他未預期的錯誤原樣丟出（由框架回 500 並記錄）。
 */
export function toRouteError(error: unknown): unknown {
  if (error instanceof ApiError && error.status === 404) return data(null, { status: 404 })
  if (error instanceof ApiError || error instanceof NetworkError || error instanceof InvalidResponseError) {
    const requestId = error instanceof ApiError ? error.requestId : undefined
    // 伺服器記錄實際原因，畫面只顯示暫時失敗
    console.error('[public-site] 公開 API 讀取失敗', error)
    const body: UnavailableErrorBody = { message: '網站資料暫時無法取得', ...(requestId ? { requestId } : {}) }
    return data(body, { status: 503 })
  }
  return error
}

/** 執行 loader 內的 API 讀取，失敗時轉成對應的路由錯誤 */
export async function loadOrThrow<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    throw toRouteError(error)
  }
}
