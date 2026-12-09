// 前端使用的 API 型別入口；產生碼位於 generated/，不可手改（npm run contracts:generate）
import type { components } from './generated/api'

export type { components, operations, paths } from './generated/api'

// 常用的薄型別別名
export type ApiSchemas = components['schemas']
export type ApiErrorResponse = components['schemas']['ErrorResponseDto']
export type ApiErrorBody = components['schemas']['ErrorBodyDto']
export type ApiErrorCode = components['schemas']['ErrorCode']
export type ApiFieldErrors = components['schemas']['FieldErrors']
export type AdminRole = components['schemas']['AdminRole']

// 後台 Cookie 與 CSRF 慣例（與 API 一致）：變更請求帶 X-CSRF-Token，值由 GET /api/v1/auth/csrf 或登入回應取得
export const CSRF_HEADER = 'X-CSRF-Token'
export const API_PREFIX = '/api/v1'
