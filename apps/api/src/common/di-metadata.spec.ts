import { Injectable } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { describe, expect, it } from 'vitest'
import { AppConfig, parseAppConfig } from '../config/app-config'

@Injectable()
class GreetingRepository {
  greet(name: string): string {
    return `你好，${name}`
  }
}

// 只靠建構子型別（emitDecoratorMetadata）注入，不使用 @Inject；若轉譯遺失 metadata 這裡會失敗
@Injectable()
class GreetingService {
  constructor(
    private readonly repository: GreetingRepository,
    private readonly config: AppConfig,
  ) {}

  greetOrigin(): string {
    return this.repository.greet(this.config.http.appOrigin)
  }
}

describe('Nest DI 與 decorator metadata（SWC 轉譯）', () => {
  it('依建構子參數型別注入', async () => {
    const config = parseAppConfig(
      {
        APP_ORIGIN: 'http://localhost:5173',
        WEB_PORT: '5173',
        API_PORT: '3000',
        INTERNAL_API_ORIGIN: 'http://127.0.0.1:3000',
        DATABASE_URL: 'postgresql://u:p@127.0.0.1:55432/app',
        SESSION_SECRET: 's'.repeat(32),
        SESSION_COOKIE_SECURE: 'false',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '1025',
        SMTP_SECURE: 'false',
        MAIL_FROM: 'Test <no-reply@example.test>',
        MEDIA_ROOT: 'storage/media',
        BACKUP_ROOT: 'storage/backups',
        MEDIA_MAX_UPLOAD_BYTES: '1',
        MEDIA_MAX_PIXELS: '1',
        MEDIA_PROCESS_CONCURRENCY: '1',
      },
      '/repo',
    )
    const moduleRef = await Test.createTestingModule({
      providers: [GreetingRepository, GreetingService, { provide: AppConfig, useValue: config }],
    }).compile()
    expect(moduleRef.get(GreetingService).greetOrigin()).toBe('你好，http://localhost:5173')
    await moduleRef.close()
  })
})
