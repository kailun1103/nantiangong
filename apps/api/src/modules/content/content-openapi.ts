import { applyDecorators } from '@nestjs/common'
import { ApiParam, ApiResponse } from '@nestjs/swagger'
import { ApiErrorResponses } from '../../common/openapi/api-responses'
import { CONTENT_KINDS } from './content-kinds'
import { ContentErrorResponseDto } from './dto/admin.dto'

const CONTENT_ERROR_DESCRIPTIONS: Readonly<Record<number, string>> = {
  409: '與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments）',
  422: '發布前檢查未通過（PUBLISH_BLOCKED，fieldErrors 與 error.issues 列出問題）',
}

// 內容端點的錯誤：409／422 使用帶額外欄位的 ContentErrorResponseDto，其他沿用共用格式
export function ApiContentErrors(...statuses: number[]): MethodDecorator {
  const plain = statuses.filter((status) => CONTENT_ERROR_DESCRIPTIONS[status] === undefined)
  const detailed = statuses.filter((status) => CONTENT_ERROR_DESCRIPTIONS[status] !== undefined)
  return applyDecorators(
    ApiErrorResponses(...plain),
    ...detailed.map((status) =>
      ApiResponse({ status, description: CONTENT_ERROR_DESCRIPTIONS[status], type: ContentErrorResponseDto }),
    ),
  )
}

export function ApiKindParam(): MethodDecorator {
  return ApiParam({
    name: 'kind',
    enum: CONTENT_KINDS,
    enumName: 'ContentKind',
    description: '內容種類；也接受小寫與連字號寫法（service、site-settings）',
  })
}

export function ApiEntryIdParam(): MethodDecorator {
  return ApiParam({
    name: 'id',
    type: 'string',
    description: '內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton',
  })
}
