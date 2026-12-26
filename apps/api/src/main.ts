import 'reflect-metadata'
import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module'
import { API_PREFIX, configureApp } from './app.setup'
import { ConfigValidationError, loadAppConfig } from './config/app-config'
import { MediaHeroService } from './modules/media/hero/media-hero.service'
import { RetentionScheduler } from './modules/retention/retention-scheduler.service'

async function bootstrap(): Promise<void> {
  // 先驗證設定，錯誤時直接列出問題並結束，不進入 Nest 初始化
  const config = loadAppConfig()

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { abortOnError: false })
  configureApp(app)
  app.enableShutdownHooks()
  await app.listen(config.http.port, config.http.host)
  Logger.log(`API 已啟動：http://${config.http.host}:${config.http.port}/${API_PREFIX}`, 'Bootstrap')
  // 補產生目前公開首頁主視覺的高解析版（既有資料、還原備份後）；背景執行，不影響啟動
  app.get(MediaHeroService).scheduleHomeHeroSync('API 啟動')
  // 每天清除保存期滿的預約個資與備份（隱私權告知第四項）
  app.get(RetentionScheduler).start()
}

bootstrap().catch((error: unknown) => {
  if (error instanceof ConfigValidationError) {
    console.error(error.message)
  } else {
    console.error('API 啟動失敗：', error)
  }
  // 啟動中途失敗時可能已有連線池等資源，直接結束程序
  process.exit(1)
})
