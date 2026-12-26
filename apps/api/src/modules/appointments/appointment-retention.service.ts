import { Injectable } from '@nestjs/common'
import { AppError } from '../../common/errors/app-error'
import { lockRowForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransactionWithRetry, type TransactionClient } from '../../database/transactions'
import { isActiveStatus } from '../booking-services/booking-rules'
import { ERASED_HASH, ERASED_NAME, retentionCutoff } from './retention'

const BATCH_SIZE = 200

// 清除預約中可識別個人的內容，只留服務、時間與狀態供統計。清除後無法復原
@Injectable()
export class AppointmentRetentionService {
  constructor(private readonly prisma: PrismaService) {}

  // 應民眾要求提前刪除；進行中的預約要先取消或完成，避免刪掉後無法聯繫
  async erase(id: string, expectedVersion: number, actorId: string, now: Date = new Date()): Promise<void> {
    await runInTransactionWithRetry(this.prisma, async (tx) => {
      if (!(await lockRowForUpdate(tx, 'appointments', id))) throw new AppError('NOT_FOUND', '找不到此預約')
      const current = await tx.appointment.findUniqueOrThrow({
        where: { id },
        select: { version: true, status: true, personalDataErasedAt: true },
      })
      if (current.version !== expectedVersion) throw new AppError('EDIT_CONFLICT')
      if (current.personalDataErasedAt !== null) throw new AppError('INVALID_TRANSITION', '這筆預約的個人資料已經刪除')
      if (isActiveStatus(current.status)) {
        throw new AppError('INVALID_TRANSITION', '請先取消、不受理或完成這筆預約，再刪除個人資料')
      }
      await eraseLocked(tx, id, actorId, now)
    })
  }

  // 清除所有保存滿三年的預約（不論狀態），回傳筆數
  async eraseExpired(now: Date = new Date()): Promise<number> {
    const where = { personalDataErasedAt: null, endSlot: { endsAt: { lt: retentionCutoff(now) } } }
    let erased = 0
    for (;;) {
      const rows = await this.prisma.appointment.findMany({ where, select: { id: true }, take: BATCH_SIZE })
      if (rows.length === 0) return erased
      for (const { id } of rows) {
        await runInTransactionWithRetry(this.prisma, async (tx) => {
          await lockRowForUpdate(tx, 'appointments', id)
          // 鎖定後再確認一次：期間可能已由管理員刪除或改期
          if ((await tx.appointment.count({ where: { ...where, id } })) === 0) return
          await eraseLocked(tx, id, null, now)
        })
        erased += 1
      }
    }
  }
}

async function eraseLocked(tx: TransactionClient, id: string, actorId: string | null, now: Date): Promise<void> {
  await tx.appointment.update({
    where: { id },
    data: {
      participantName: ERASED_NAME,
      phoneNormalized: '',
      lineId: null,
      note: null,
      internalNote: null,
      requestHash: ERASED_HASH,
      personalDataErasedAt: now,
      version: { increment: 1 },
    },
  })
  // 取消、改期原因是自由填寫的文字，可能提到個人情況
  await tx.appointmentLog.updateMany({ where: { appointmentId: id }, data: { reason: null } })
  await tx.appointmentLog.create({ data: { appointmentId: id, action: 'DATA_ERASED', actorId } })
}
