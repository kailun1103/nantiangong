import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { AppConfig } from '../../config/app-config'
import { AppointmentRetentionService } from '../appointments/appointment-retention.service'
import { pruneExpiredBackups } from '../ops/backup-retention'

const DAY_MS = 24 * 60 * 60 * 1000

// API 啟動時與之後每 24 小時執行一次。由 main.ts 啟動，測試與 CLI 建立的 app 不會自動執行；
// 失敗只記錄，不影響服務，下一次會再試
@Injectable()
export class RetentionScheduler implements OnModuleDestroy {
  private readonly logger = new Logger(RetentionScheduler.name)
  private timer: NodeJS.Timeout | undefined
  private running: Promise<void> = Promise.resolve()

  constructor(
    private readonly config: AppConfig,
    private readonly appointments: AppointmentRetentionService,
  ) {}

  start(): void {
    if (this.timer !== undefined) return
    const tick = (): void => {
      this.running = this.run()
    }
    this.timer = setInterval(tick, DAY_MS)
    this.timer.unref()
    tick()
  }

  // 等進行中的清除結束，再讓資料庫斷線
  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer)
    await this.running
  }

  async run(now: Date = new Date()): Promise<void> {
    try {
      const erased = await this.appointments.eraseExpired(now)
      if (erased > 0) this.logger.log(`已清除 ${erased} 筆保存期滿的預約個資`)
    } catch (error) {
      this.logger.error('清除期滿的預約個資失敗', error instanceof Error ? error.stack : String(error))
    }
    try {
      const { removed, needsReview } = await pruneExpiredBackups(this.config.storage.backupRoot, now)
      if (removed.length > 0) this.logger.log(`已刪除超過 90 天的備份：${removed.join('、')}`)
      if (needsReview.length > 0) this.logger.warn(`自行命名的備份已超過 90 天，請確認後手動刪除：${needsReview.join('、')}`)
    } catch (error) {
      this.logger.error('清除過期備份失敗', error instanceof Error ? error.stack : String(error))
    }
  }
}
