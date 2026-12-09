import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common'
import type { Request, Response } from 'express'
import { AppError, type FieldErrors } from '../../common/errors/app-error'
import { getRequestId } from '../../common/http/request-id'
import type { ContentEntryDetailDto, ContentPublishIssueDto, ContentReferenceDto } from './dto/admin.dto'

// 內容端點附帶額外資訊的錯誤；由 ContentErrorFilter 輸出在 error 物件內（其他欄位與共用格式相同）
export interface ContentErrorDetails {
  current?: ContentEntryDetailDto
  references?: ContentReferenceDto[]
  futureActiveAppointments?: number
  issues?: ContentPublishIssueDto[]
}

export class ContentDetailedError extends AppError {
  readonly details: ContentErrorDetails

  constructor(
    code: ConstructorParameters<typeof AppError>[0],
    options: { message?: string; fieldErrors?: FieldErrors; details: ContentErrorDetails },
  ) {
    super(code, { message: options.message, fieldErrors: options.fieldErrors })
    this.name = 'ContentDetailedError'
    this.details = options.details
  }
}

// 交易內偵測到版本衝突時拋出；交易外補上 current（伺服器最新狀態）再回應
export class ContentVersionConflict extends Error {
  constructor(readonly entryId: string) {
    super('EDIT_CONFLICT')
    this.name = 'ContentVersionConflict'
  }
}

@Catch(ContentDetailedError)
export class ContentErrorFilter implements ExceptionFilter<ContentDetailedError> {
  catch(exception: ContentDetailedError, host: ArgumentsHost): void {
    const http = host.switchToHttp()
    const request = http.getRequest<Request>()
    const response = http.getResponse<Response>()
    if (response.headersSent) {
      response.end()
      return
    }
    response.status(exception.status).json({
      error: {
        code: exception.code,
        message: exception.message,
        fieldErrors: exception.fieldErrors,
        requestId: getRequestId(request),
        ...exception.details,
      },
    })
  }
}
