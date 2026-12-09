import { Global, Module } from '@nestjs/common'
import { AppConfig, loadAppConfig } from './app-config'

// 全域設定模組：在 DI 建立時才讀取並驗證環境變數，測試可用 overrideProvider(AppConfig) 覆寫
@Global()
@Module({
  providers: [{ provide: AppConfig, useFactory: (): AppConfig => loadAppConfig() }],
  exports: [AppConfig],
})
export class AppConfigModule {}
