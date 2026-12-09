// 共用工具入口；下一階段模組只使用、不修改
export * from './auth'
export { AppError } from './errors/app-error'
export type { AppErrorOptions, FieldErrors } from './errors/app-error'
export { DEFAULT_ERROR_MESSAGES, ERROR_CODES, ERROR_HTTP_STATUS, isErrorCode } from './errors/error-codes'
export type { ErrorCode } from './errors/error-codes'
export { ErrorBodyDto, ErrorResponseDto } from './errors/error-response.dto'
export { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PaginationMetaDto, PaginationQueryDto, toSkipTake } from './http/pagination.dto'
export { REQUEST_ID_HEADER, RequestId, getRequestId } from './http/request-id'
export { ok, paginated } from './http/responses'
export type { DataResponse, PaginatedResponse, PaginationMeta } from './http/responses'
export { ApiDataResponse, ApiErrorResponses, ApiPaginatedResponse } from './openapi/api-responses'
export { generateSecureToken, sha256Hex, timingSafeEqualString } from './security/tokens'
export { normalizeEmail } from './text/normalize-email'
export {
  TAIPEI_TIME_ZONE,
  addDays,
  diffDays,
  formatTaipeiDateTime,
  isDateString,
  taipeiDayRange,
  taipeiStartOfDay,
  taipeiToday,
  toTaipeiDateString,
} from './time/taipei-time'
export type { DateString, InstantRange } from './time/taipei-time'
export { createValidationPipe, toFieldErrors } from './validation/validation'
