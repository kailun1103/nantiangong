import type { INestApplication } from '@nestjs/common'
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger'
import { FIELD_ERRORS_SCHEMA_NAME, ErrorResponseDto } from '../common/errors/error-response.dto'
import { PaginationMetaDto } from '../common/http/pagination.dto'
import { CSRF_HEADER, SESSION_COOKIE_NAME } from '../modules/auth/auth.constants'

const ERROR_RESPONSE_REF = '#/components/schemas/ErrorResponseDto'
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const

// 由已建立（不需 init）的 Nest app 產生 OpenAPI 文件；輸出穩定，不含時間或隨機值
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('南天宮網站 API')
    .setDescription(
      [
        '前綴 /api/v1；JSON 使用 camelCase。',
        '單筆回應 { data }，列表回應 { data, meta: { page, pageSize, total } }。',
        '錯誤回應 { error: { code, message, fieldErrors, requestId } }。',
        `後台使用 Cookie（${SESSION_COOKIE_NAME}）登入；所有變更請求需帶 ${CSRF_HEADER}（GET /auth/csrf 取得）與同源 Origin。`,
      ].join('\n\n'),
    )
    .setVersion('1.0.0')
    .addCookieAuth(SESSION_COOKIE_NAME, { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE_NAME }, 'session')
    .addApiKey({ type: 'apiKey', in: 'header', name: CSRF_HEADER }, 'csrf')
    .build()

  const document = SwaggerModule.createDocument(app, config, {
    extraModels: [ErrorResponseDto, PaginationMetaDto],
    operationIdFactory: (controllerKey: string, methodKey: string) => {
      const controller = controllerKey.replace(/Controller$/, '')
      return `${controller.charAt(0).toLowerCase()}${controller.slice(1)}${methodKey.charAt(0).toUpperCase()}${methodKey.slice(1)}`
    },
  })
  return normalizeOpenApiDocument(document)
}

// 補上 FieldErrors 遞迴 schema、每個操作的 default 錯誤回應，並將 paths／schemas／tags 依名稱排序
export function normalizeOpenApiDocument(document: OpenAPIObject): OpenAPIObject {
  const schemas = { ...(document.components?.schemas ?? {}) }
  schemas[FIELD_ERRORS_SCHEMA_NAME] = {
    type: 'object',
    description: '欄位錯誤；值為訊息陣列或下一層欄位錯誤',
    additionalProperties: {
      oneOf: [{ type: 'array', items: { type: 'string' } }, { $ref: `#/components/schemas/${FIELD_ERRORS_SCHEMA_NAME}` }],
    },
  }

  const paths: OpenAPIObject['paths'] = {}
  for (const path of Object.keys(document.paths).sort()) {
    const item = { ...document.paths[path] }
    for (const method of HTTP_METHODS) {
      const operation = item[method]
      if (operation === undefined) continue
      item[method] = {
        ...operation,
        responses: {
          ...operation.responses,
          default: operation.responses.default ?? {
            description: '錯誤（格式見 ErrorResponseDto）',
            content: { 'application/json': { schema: { $ref: ERROR_RESPONSE_REF } } },
          },
        },
      }
    }
    paths[path] = item
  }

  return {
    ...document,
    paths,
    tags: [...(document.tags ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    components: {
      ...document.components,
      schemas: sortKeys(schemas),
    },
  }
}

function sortKeys<T>(record: Record<string, T>): Record<string, T> {
  const sorted: Record<string, T> = {}
  for (const key of Object.keys(record).sort()) sorted[key] = record[key]
  return sorted
}
