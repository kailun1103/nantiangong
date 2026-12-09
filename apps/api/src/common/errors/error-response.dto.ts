import { ApiProperty } from '@nestjs/swagger'
import type { FieldErrors } from './app-error'
import { ERROR_CODES, type ErrorCode } from './error-codes'

// FieldErrors 是遞迴結構，schema 由 openapi-document.ts 補進 components.schemas.FieldErrors
export const FIELD_ERRORS_SCHEMA_NAME = 'FieldErrors'

export class ErrorBodyDto {
  @ApiProperty({ enum: ERROR_CODES, enumName: 'ErrorCode', description: '錯誤碼，前端依此判斷行為' })
  code!: ErrorCode

  @ApiProperty({ description: '給使用者閱讀的訊息（繁體中文）' })
  message!: string

  @ApiProperty({
    description: '欄位錯誤；葉節點為訊息陣列，巢狀物件／陣列以屬性名或索引為鍵',
    allOf: [{ $ref: `#/components/schemas/${FIELD_ERRORS_SCHEMA_NAME}` }],
  })
  fieldErrors!: FieldErrors

  @ApiProperty({ description: '對應回應標頭 X-Request-Id，回報問題時提供' })
  requestId!: string
}

export class ErrorResponseDto {
  @ApiProperty({ type: () => ErrorBodyDto })
  error!: ErrorBodyDto
}
