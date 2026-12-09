import { applyDecorators, type Type } from '@nestjs/common'
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger'
import { ErrorResponseDto } from '../errors/error-response.dto'
import { PaginationMetaDto } from '../http/pagination.dto'

interface DataResponseOptions {
  status?: number
  description?: string
  isArray?: boolean
}

// { data: Model } 或 { data: Model[] } 的回應 schema
// 用法：@ApiDataResponse(AppointmentDto)、@ApiDataResponse(SlotDto, { status: 201 })
export function ApiDataResponse(model: Type<unknown>, options: DataResponseOptions = {}): MethodDecorator {
  const item = { $ref: getSchemaPath(model) }
  return applyDecorators(
    ApiExtraModels(model),
    ApiResponse({
      status: options.status ?? 200,
      description: options.description ?? '成功',
      schema: {
        type: 'object',
        required: ['data'],
        properties: { data: options.isArray ? { type: 'array', items: item } : item },
      },
    }),
  )
}

// { data: Model[], meta: { page, pageSize, total } } 的回應 schema
// 用法：@ApiPaginatedResponse(AppointmentListItemDto)
export function ApiPaginatedResponse(model: Type<unknown>, options: { description?: string } = {}): MethodDecorator {
  return applyDecorators(
    ApiExtraModels(model, PaginationMetaDto),
    ApiResponse({
      status: 200,
      description: options.description ?? '成功',
      schema: {
        type: 'object',
        required: ['data', 'meta'],
        properties: {
          data: { type: 'array', items: { $ref: getSchemaPath(model) } },
          meta: { $ref: getSchemaPath(PaginationMetaDto) },
        },
      },
    }),
  )
}

const ERROR_DESCRIPTIONS: Readonly<Record<number, string>> = {
  400: '輸入資料有誤（VALIDATION_ERROR）',
  401: '未登入或登入已失效（UNAUTHENTICATED）',
  403: '權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID）',
  404: '找不到資料（NOT_FOUND）',
  409: '與目前狀態衝突',
  413: '內容過大（PAYLOAD_TOO_LARGE）',
  429: '請求過於頻繁（RATE_LIMITED）',
}

// 宣告端點可能的錯誤狀態；所有操作另外會自動加上 default 錯誤回應
// 用法：@ApiErrorResponses(400, 401, 409)
export function ApiErrorResponses(...statuses: number[]): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({ status, description: ERROR_DESCRIPTIONS[status] ?? '錯誤', type: ErrorResponseDto }),
    ),
  )
}
