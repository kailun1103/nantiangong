import { type INestApplication, RequestMethod } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { SwaggerModule } from '@nestjs/swagger'
import type { NextFunction, Request, Response } from 'express'
import { AppExceptionFilter } from './common/errors/app-exception.filter'
import { verifyJsonDepth } from './common/http/json-depth'
import { requestIdMiddleware } from './common/http/request-id'
import { createValidationPipe } from './common/validation/validation'
import { AppConfig } from './config/app-config'
import { SessionStoreService } from './modules/auth/session/session-store.service'
import { createSessionExpiryMiddleware, createSessionMiddleware } from './modules/auth/session/session.middleware'
import { buildOpenApiDocument } from './openapi/openapi-document'

export const API_PREFIX = 'api/v1'
export const SWAGGER_PATH = 'api/docs'

// JSON body 上限；長文內容 payload 也在此範圍內
const JSON_BODY_LIMIT = '2mb'

// 全域前綴 /api/v1；GET /media/* 為同源媒體端點，不加前綴（media 模組用 @Controller('media')）
export function applyRoutingConfig(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX, { exclude: [{ path: 'media/*path', method: RequestMethod.GET }] })
}

// main.ts 與測試共用的完整設定：proxy、body、request ID、session、前綴、驗證、錯誤格式、Swagger
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(AppConfig)

  // web 伺服器從本機轉送請求；信任 loopback 的 X-Forwarded-* 以取得真實 IP（限流）與 HTTPS 狀態
  app.set('trust proxy', 'loopback')
  app.disable('x-powered-by')
  // 解析前先檢查巢狀層數：過深的 JSON 回 400，不會在驗證時耗盡堆疊變成 500
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT, verify: verifyJsonDepth })

  app.use(requestIdMiddleware)
  app.use(apiResponseHeaders)
  app.use(createSessionMiddleware(app.get(SessionStoreService).getStore(), config))
  app.use(createSessionExpiryMiddleware(config))

  applyRoutingConfig(app)
  app.useGlobalPipes(createValidationPipe())
  app.useGlobalFilters(new AppExceptionFilter())

  if (config.swaggerEnabled) {
    SwaggerModule.setup(SWAGGER_PATH, app, () => buildOpenApiDocument(app))
  }
}

// API 回應預設不快取（含登入狀態）；個別端點可用 @Header() 覆寫
function apiResponseHeaders(req: Request, res: Response, next: NextFunction): void {
  if (req.path.startsWith(`/${API_PREFIX}/`)) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
  }
  next()
}
