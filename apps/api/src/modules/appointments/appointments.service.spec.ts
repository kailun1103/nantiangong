import { Test } from '@nestjs/testing'
import { describe, expect, it, vi } from 'vitest'
import { AppError } from '../../common/errors/app-error'
import { PrismaService } from '../../database/prisma.service'
import { AppointmentsService, normalizeCreateRequest, parseStoredReceipt } from './appointments.service'
import type { AppointmentReceiptDto, CreateAppointmentDto } from './dto/appointment.dto'
import { computeRequestHash } from './request-hash'

// 公開申請在交易以外的分支：申請編號撞號重試、同 key 併發讀回、回執格式損壞。
// 交易內的名額與鎖定規則由整合測試（test/booking）以真實資料庫驗證；這裡以假的 Prisma 觸發罕見的錯誤路徑

const KEY = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const DTO: CreateAppointmentDto = {
  serviceId: 'AAAAAAAA-1111-4111-8111-111111111111',
  slotId: 'BBBBBBBB-2222-4222-8222-222222222222',
  participantName: '  王小明 ',
  phone: '0912-345-678',
  lineId: '  ',
  note: '第一次來',
}

const RECEIPT: AppointmentReceiptDto = {
  reference: 'NT261212-ABCDE',
  status: 'PENDING',
  serviceName: '收驚',
  date: '2026-12-15',
  startTime: '09:00',
  endTime: '10:00',
  startsAt: '2026-12-15T01:00:00.000Z',
  endsAt: '2026-12-15T02:00:00.000Z',
}

// pg 的唯一限制錯誤（database-errors 以 code＋severity 判斷）
function uniqueViolation(): Error {
  return Object.assign(new Error('duplicate key value violates unique constraint "appointments_reference_key"'), {
    code: '23505',
    severity: 'ERROR',
  })
}

interface FakePrisma {
  appointment: { findUnique: ReturnType<typeof vi.fn> }
  $transaction: ReturnType<typeof vi.fn>
}

async function createService(prisma: FakePrisma): Promise<AppointmentsService> {
  const moduleRef = await Test.createTestingModule({
    providers: [AppointmentsService, { provide: PrismaService, useValue: prisma }],
  }).compile()
  return moduleRef.get(AppointmentsService)
}

function fakePrisma(): FakePrisma {
  return { appointment: { findUnique: vi.fn().mockResolvedValue(null) }, $transaction: vi.fn() }
}

const requestHash = computeRequestHash(normalizeCreateRequest(DTO))

describe('AppointmentsService.createPublic（交易外的分支）', () => {
  it('申請編號撞號時換新編號重試，第三次成功就回傳回執', async () => {
    const prisma = fakePrisma()
    prisma.$transaction
      .mockRejectedValueOnce(uniqueViolation())
      .mockRejectedValueOnce(uniqueViolation())
      .mockResolvedValueOnce(RECEIPT)
    const service = await createService(prisma)

    await expect(service.createPublic(DTO, KEY)).resolves.toEqual(RECEIPT)
    expect(prisma.$transaction).toHaveBeenCalledTimes(3)
    // 每次失敗後都先以 key 讀回，確認不是同 key 併發
    expect(prisma.appointment.findUnique).toHaveBeenCalledTimes(3)
  })

  it('連續三次撞號後放棄並拋出原本的錯誤（不無限重試）', async () => {
    const prisma = fakePrisma()
    const error = uniqueViolation()
    prisma.$transaction.mockRejectedValue(error)
    const service = await createService(prisma)

    await expect(service.createPublic(DTO, KEY)).rejects.toBe(error)
    expect(prisma.$transaction).toHaveBeenCalledTimes(3)
  })

  it('同 key 併發：唯一限制失敗後讀回同內容的那筆，回傳原回執而不是額滿或錯誤', async () => {
    const prisma = fakePrisma()
    prisma.appointment.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ requestHash, createReceipt: RECEIPT })
    prisma.$transaction.mockRejectedValueOnce(uniqueViolation())
    const service = await createService(prisma)

    await expect(service.createPublic(DTO, KEY.toUpperCase())).resolves.toEqual(RECEIPT)
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
    // key 以小寫查詢：大小寫不同的同一個 UUID 視為同一次提交
    expect(prisma.appointment.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({ where: { idempotencyKey: KEY } }))
  })

  it('同 key 併發但內容不同：回 IDEMPOTENCY_CONFLICT', async () => {
    const prisma = fakePrisma()
    prisma.appointment.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ requestHash: 'other', createReceipt: RECEIPT })
    prisma.$transaction.mockRejectedValueOnce(uniqueViolation())
    const service = await createService(prisma)

    await expect(service.createPublic(DTO, KEY)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
  })

  it('其他資料庫錯誤不重試、不讀回，直接拋出', async () => {
    const prisma = fakePrisma()
    const error = Object.assign(new Error('check violation'), { code: '23514', severity: 'ERROR' })
    prisma.$transaction.mockRejectedValueOnce(error)
    const service = await createService(prisma)

    await expect(service.createPublic(DTO, KEY)).rejects.toBe(error)
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
    expect(prisma.appointment.findUnique).toHaveBeenCalledTimes(1)
  })

  it('既有紀錄的回執格式損壞時回 INTERNAL_ERROR，不把壞資料回給民眾', async () => {
    const prisma = fakePrisma()
    prisma.appointment.findUnique.mockResolvedValueOnce({ requestHash, createReceipt: { reference: 'NT261212-ABCDE' } })
    const service = await createService(prisma)

    const error = await service.createPublic(DTO, KEY).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(AppError)
    expect(error).toMatchObject({ code: 'INTERNAL_ERROR' })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('Idempotency-Key 缺少或不是 UUID 時回 BAD_REQUEST，不查資料庫', async () => {
    const prisma = fakePrisma()
    const service = await createService(prisma)
    await expect(service.createPublic(DTO, undefined)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(service.createPublic(DTO, 'not-a-uuid')).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(prisma.appointment.findUnique).not.toHaveBeenCalled()
  })
})

describe('normalizeCreateRequest', () => {
  it('id 轉小寫、姓名去空白、電話正規化、空白的選填欄位變成 null、未帶時段數為 1', () => {
    expect(normalizeCreateRequest(DTO)).toEqual({
      serviceId: 'aaaaaaaa-1111-4111-8111-111111111111',
      slotId: 'bbbbbbbb-2222-4222-8222-222222222222',
      slotCount: 1,
      participantName: '王小明',
      phone: '0912345678',
      lineId: null,
      note: '第一次來',
    })
  })

  it('姓名只有空白、電話格式無效時回欄位錯誤', () => {
    expect(() => normalizeCreateRequest({ ...DTO, participantName: '　 ' })).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR', fieldErrors: { participantName: ['請輸入姓名'] } }),
    )
    expect(() => normalizeCreateRequest({ ...DTO, phone: '12345' })).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR', fieldErrors: { phone: [expect.any(String)] } }),
    )
  })
})

describe('parseStoredReceipt', () => {
  it('完整的回執原樣讀出', () => {
    expect(parseStoredReceipt(RECEIPT)).toEqual(RECEIPT)
  })

  it('不是物件、狀態不明或缺任何字串欄位時回 undefined', () => {
    expect(parseStoredReceipt(null)).toBeUndefined()
    expect(parseStoredReceipt([RECEIPT])).toBeUndefined()
    expect(parseStoredReceipt({ ...RECEIPT, status: 'UNKNOWN' })).toBeUndefined()
    expect(parseStoredReceipt({ ...RECEIPT, endsAt: 123 })).toBeUndefined()
    const missing = Object.fromEntries(Object.entries(RECEIPT).filter(([key]) => key !== 'serviceName'))
    expect(parseStoredReceipt(missing)).toBeUndefined()
  })
})
