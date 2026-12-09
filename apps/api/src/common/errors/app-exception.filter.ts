import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common'
import type { Request, Response } from 'express'
import { getRequestId } from '../http/request-id'
import type { FieldErrors } from './app-error'
import type { ErrorCode } from './error-codes'
import { mapException } from './exception-mapper'

export interface ErrorResponseBody {
  error: {
    code: ErrorCode
    message: string
    fieldErrors: FieldErrors
    requestId: string
  }
}

// 全域錯誤格式：{ error: { code, message, fieldErrors, requestId } }；5xx 在伺服器紀錄完整原因
@Catch()
export class AppExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpError')

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') throw exception
    const http = host.switchToHttp()
    const request = http.getRequest<Request>()
    const response = http.getResponse<Response>()
    const mapped = mapException(exception)
    const requestId = getRequestId(request)

    if (mapped.status >= 500) {
      this.logger.error(
        `[${requestId}] ${request.method} ${request.originalUrl} → ${mapped.status} ${mapped.code}`,
        describeForLog(exception),
      )
    }

    if (response.headersSent) {
      // 回應已開始傳送，無法改寫成 JSON；結束連線讓客戶端得知失敗
      response.end()
      return
    }

    const body: ErrorResponseBody = {
      error: { code: mapped.code, message: mapped.message, fieldErrors: mapped.fieldErrors, requestId },
    }
    response.status(mapped.status).json(body)
  }
}

// 只寫入伺服器紀錄：含 stack 與 cause 鏈
function describeForLog(exception: unknown): string {
  const parts: string[] = []
  let current: unknown = exception
  for (let depth = 0; current !== undefined && depth < 5; depth += 1) {
    if (current instanceof Error) {
      parts.push(current.stack ?? `${current.name}: ${current.message}`)
      current = current.cause
    } else {
      parts.push(String(current))
      current = undefined
    }
  }
  return parts.join('\nCaused by: ')
}
