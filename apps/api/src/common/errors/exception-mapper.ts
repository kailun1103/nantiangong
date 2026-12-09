import { HttpException } from '@nestjs/common'
import { getDatabaseErrorInfo, isDatabaseUnavailableError, SQLSTATE } from '../../database/database-errors'
import { JSON_TOO_DEEP_TYPE, MAX_JSON_DEPTH } from '../http/json-depth'
import { AppError, type FieldErrors } from './app-error'
import { DEFAULT_ERROR_MESSAGES, ERROR_HTTP_STATUS, type ErrorCode } from './error-codes'

export interface MappedError {
  status: number
  code: ErrorCode
  message: string
  fieldErrors: FieldErrors
}

// 把任何例外轉成對外的錯誤內容；不帶出 stack、SQL 或原始訊息
export function mapException(exception: unknown): MappedError {
  if (exception instanceof AppError) {
    return { status: exception.status, code: exception.code, message: exception.message, fieldErrors: exception.fieldErrors }
  }
  if (exception instanceof HttpException) return mapHttpStatus(exception.getStatus())

  const bodyParserStatus = getBodyParserErrorStatus(exception)
  if (bodyParserStatus !== undefined) {
    if (Reflect.get(Object(exception), 'type') === JSON_TOO_DEEP_TYPE) {
      return build('BAD_REQUEST', `請求內容的巢狀層數過多（上限 ${MAX_JSON_DEPTH} 層）`)
    }
    if (bodyParserStatus === 400) return build('BAD_REQUEST', '請求內容無法解析，請確認為正確的 JSON')
    return mapHttpStatus(bodyParserStatus)
  }

  if (isDatabaseUnavailableError(exception)) return build('DEPENDENCY_UNAVAILABLE')

  const dbError = getDatabaseErrorInfo(exception)
  if (dbError !== undefined) {
    if (dbError.prismaCode === 'P2025') return build('NOT_FOUND')
    switch (dbError.sqlState) {
      case SQLSTATE.uniqueViolation:
        return build('CONFLICT', '資料與既有資料重複')
      case SQLSTATE.exclusionViolation:
        return build('CONFLICT', '時間範圍與既有資料重疊')
      case SQLSTATE.foreignKeyViolation:
      case SQLSTATE.restrictViolation:
        return build('CONFLICT', '關聯資料不存在或仍被使用')
      case SQLSTATE.serializationFailure:
      case SQLSTATE.deadlockDetected:
        return build('CONFLICT', '資料正被其他操作更新，請稍後再試')
      case SQLSTATE.checkViolation:
      case SQLSTATE.notNullViolation:
        return build('VALIDATION_ERROR', '資料不符合限制')
      case SQLSTATE.invalidTextRepresentation:
        return build('VALIDATION_ERROR', '資料格式不正確')
      default:
        break
    }
  }
  return build('INTERNAL_ERROR')
}

function mapHttpStatus(status: number): MappedError {
  switch (status) {
    // Nest 內建 pipe（ParseUUIDPipe 等）與 JSON 解析錯誤；欄位驗證由 ValidationPipe 以 VALIDATION_ERROR 回報
    case 400:
      return build('BAD_REQUEST')
    case 401:
      return build('UNAUTHENTICATED')
    case 403:
      return build('FORBIDDEN')
    case 404:
      return build('NOT_FOUND')
    case 409:
      return build('CONFLICT')
    case 413:
      return build('PAYLOAD_TOO_LARGE')
    case 415:
      return build('UNSUPPORTED_MEDIA_TYPE')
    case 429:
      return build('RATE_LIMITED')
    case 503:
      return build('DEPENDENCY_UNAVAILABLE')
    default:
      if (status >= 400 && status < 500) return { ...build('BAD_REQUEST'), status }
      return build('INTERNAL_ERROR')
  }
}

function build(code: ErrorCode, message?: string): MappedError {
  return { status: ERROR_HTTP_STATUS[code], code, message: message ?? DEFAULT_ERROR_MESSAGES[code], fieldErrors: {} }
}

// body-parser／raw-body 的錯誤（http-errors）：有 type、status 與 expose
function getBodyParserErrorStatus(exception: unknown): number | undefined {
  if (!(exception instanceof Error) || typeof exception !== 'object') return undefined
  const type: unknown = Reflect.get(exception, 'type')
  const status: unknown = Reflect.get(exception, 'status')
  if (typeof type !== 'string' || typeof status !== 'number') return undefined
  if (!/^(entity|request|encoding|charset|parameters)\./.test(type)) return undefined
  return status
}
