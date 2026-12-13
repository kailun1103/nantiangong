import { Test } from '@nestjs/testing'
import { describe, expect, it, vi } from 'vitest'
import { PrismaService } from '../../database/prisma.service'
import { AuditService } from '../audit/audit.service'
import { AppointmentAdminService } from './appointment-admin.service'
import { EXPORT_ROW_LIMIT } from './dto/appointment.dto'

// CSV 匯出的筆數上限：超過時要求縮小範圍，不讀資料、不寫匯出紀錄。
// 實際匯出內容由 test/booking/appointments-admin.int-spec.ts 驗證；建立 5001 筆真實資料太慢，這裡以假的 Prisma 觸發

async function createService(total: number) {
  const prisma = {
    appointment: { count: vi.fn().mockResolvedValue(total), findMany: vi.fn().mockResolvedValue([]) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  }
  const audit = { record: vi.fn() }
  const moduleRef = await Test.createTestingModule({
    providers: [AppointmentAdminService, { provide: PrismaService, useValue: prisma }, { provide: AuditService, useValue: audit }],
  }).compile()
  return { service: moduleRef.get(AppointmentAdminService), prisma, audit }
}

const NOW = new Date('2026-12-12T02:00:00Z')

describe('AppointmentAdminService.exportCsv 筆數上限', () => {
  it(`超過 ${EXPORT_ROW_LIMIT} 筆時回欄位錯誤並提示縮小日期範圍`, async () => {
    const { service, prisma, audit } = await createService(EXPORT_ROW_LIMIT + 1)
    const error = await service
      .exportCsv({ page: 1, pageSize: 20, from: '2026-01-01', to: '2026-12-31' }, 'actor', 'req-1', NOW)
      .catch((caught: unknown) => caught)
    expect(error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: `符合條件的預約共 ${EXPORT_ROW_LIMIT + 1} 筆，超過匯出上限 ${EXPORT_ROW_LIMIT} 筆，請縮小日期範圍`,
      fieldErrors: { from: [expect.stringContaining('請縮小日期範圍')] },
    })
    expect(prisma.appointment.findMany).not.toHaveBeenCalled()
    expect(audit.record).not.toHaveBeenCalled()
  })

  it(`剛好 ${EXPORT_ROW_LIMIT} 筆仍可匯出，檔名用台北日期並寫入匯出紀錄`, async () => {
    const { service, audit } = await createService(EXPORT_ROW_LIMIT)
    const result = await service.exportCsv({ page: 1, pageSize: 20 }, 'actor', undefined, new Date('2026-12-12T17:00:00Z'))
    // UTC 12-12 17:00 已是台北 12-13
    expect(result.filename).toBe('appointments-20261213.csv')
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'appointment.exported', requestId: null, changes: expect.objectContaining({ count: 0 }) }),
    )
  })
})
