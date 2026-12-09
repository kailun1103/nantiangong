import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor, PayloadTooLargeException } from '@nestjs/common'
import { catchError, type Observable, throwError } from 'rxjs'
import { AppError } from '../../../common/errors/app-error'
import { AppConfig } from '../../../config/app-config'
import { formatByteLimit } from '../media.constants'

// 上傳超過 MEDIA_MAX_UPLOAD_BYTES 時 multer 會在收檔途中中斷（PayloadTooLargeException）；
// 改成與 ingest 相同、寫明上限的訊息。須放在 FileInterceptor 之前（外層）
@Injectable()
export class UploadLimitInterceptor implements NestInterceptor {
  constructor(private readonly config: AppConfig) {}

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if (!(error instanceof PayloadTooLargeException)) return throwError(() => error)
        const message = `檔案超過上限 ${formatByteLimit(this.config.media.maxUploadBytes)}`
        return throwError(() => new AppError('PAYLOAD_TOO_LARGE', { message, cause: error }))
      }),
    )
  }
}
