import type { ModuleMetadata } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test, type TestingModuleBuilder } from '@nestjs/testing'
import request from 'supertest'
import type TestAgent from 'supertest/lib/agent'
import { AppModule } from '../../src/app.module'
import { configureApp } from '../../src/app.setup'
import { AppConfig, loadAppConfig } from '../../src/config/app-config'
import { PrismaService } from '../../src/database/prisma.service'

export interface CreateTestAppOptions {
  // 覆寫環境變數（只影響這個 app），例如 { RATE_LIMIT_LOGIN_LIMIT: '3' }
  env?: Record<string, string>
  // 測試專用的 controllers／providers／imports，與 AppModule 一起註冊
  controllers?: ModuleMetadata['controllers']
  providers?: ModuleMetadata['providers']
  imports?: ModuleMetadata['imports']
  // 進一步覆寫 provider，例如 builder.overrideProvider(MailService).useValue(...)
  override?: (builder: TestingModuleBuilder) => TestingModuleBuilder
}

export interface TestApp {
  app: NestExpressApplication
  prisma: PrismaService
  config: AppConfig
  // 不帶 Cookie 的單次請求：testApp.http().get('/api/v1/health/live')
  http: () => TestAgent
  close: () => Promise<void>
}

// 建立與 main.ts 相同設定（session、CSRF、filter、前綴、ValidationPipe）的完整 API，連到測試資料庫
export async function createTestApp(options: CreateTestAppOptions = {}): Promise<TestApp> {
  let builder = Test.createTestingModule({
    imports: [AppModule, ...(options.imports ?? [])],
    controllers: options.controllers ?? [],
    providers: options.providers ?? [],
  })
    .overrideProvider(AppConfig)
    .useValue(loadAppConfig(options.env ?? {}))
  if (options.override !== undefined) builder = options.override(builder)

  const moduleRef = await builder.compile()
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error', 'warn'] })
  configureApp(app)
  await app.init()

  return {
    app,
    prisma: app.get(PrismaService),
    config: app.get(AppConfig),
    http: () => request(app.getHttpServer()),
    close: () => app.close(),
  }
}
