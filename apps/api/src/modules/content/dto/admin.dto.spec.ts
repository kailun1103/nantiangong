import { describe, expect, it } from 'vitest'
import { AppError } from '../../../common/errors/app-error'
import { createValidationPipe } from '../../../common/validation/validation'
import { RescheduleAppointmentDto, UpdateAppointmentStatusDto } from '../../appointments/dto/appointment.dto'
import { ArchiveContentDto, UnpublishContentDto } from './admin.dto'

// 下架原因的字數：和封存原因、預約的取消／不受理／改期原因用同一種算法
// （class-validator 的 MaxLength，內部是 validator 的 isLength：emoji、罕用字算 1 字，接在字後的 U+FE0F 不另計）

type DtoClass = new () => object

async function validate(metatype: DtoClass, body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype })
}

async function fieldErrors(metatype: DtoClass, body: unknown): Promise<unknown> {
  try {
    await validate(metatype, body)
  } catch (error) {
    if (error instanceof AppError) return error.fieldErrors
    throw error
  }
  throw new Error('預期驗證失敗')
}

const PRAY = '🙏'
const HEART = '❤️'

describe('下架原因字數（300）', () => {
  it('300 個 emoji 可以下架，301 個回「原因不可超過 300 字」', async () => {
    await expect(validate(UnpublishContentDto, { expectedVersion: 1, reason: PRAY.repeat(300) })).resolves.toMatchObject({
      reason: PRAY.repeat(300),
    })
    expect(await fieldErrors(UnpublishContentDto, { expectedVersion: 1, reason: PRAY.repeat(301) })).toEqual({
      reason: ['原因不可超過 300 字'],
    })
  })

  it('❤️（字後接 U+FE0F）算 1 字；前後空白不計入', async () => {
    await expect(validate(UnpublishContentDto, { expectedVersion: 1, reason: `  ${HEART.repeat(300)}\n` })).resolves.toMatchObject({
      reason: HEART.repeat(300),
    })
    expect(await fieldErrors(UnpublishContentDto, { expectedVersion: 1, reason: HEART.repeat(301) })).toEqual({
      reason: ['原因不可超過 300 字'],
    })
  })

  it('沒填或只有空白：只回「請填寫原因」，不夾帶字數訊息', async () => {
    expect(await fieldErrors(UnpublishContentDto, { expectedVersion: 1, reason: '   ' })).toEqual({ reason: ['請填寫原因'] })
    expect(await fieldErrors(UnpublishContentDto, { expectedVersion: 1 })).toEqual({ reason: ['請填寫原因'] })
    expect(await fieldErrors(UnpublishContentDto, { expectedVersion: 1, reason: 42 })).toEqual({ reason: ['請填寫原因'] })
  })
})

describe('原因欄位的字數算法一致', () => {
  // 同一段文字在各個原因欄位的結果相同：剛好上限可以，多 1 個字被擋
  const cases: Array<{ name: string; dto: DtoClass; max: number; body: (reason: string) => object }> = [
    { name: '下架', dto: UnpublishContentDto, max: 300, body: (reason) => ({ expectedVersion: 1, reason }) },
    { name: '封存', dto: ArchiveContentDto, max: 300, body: (reason) => ({ expectedVersion: 1, reason }) },
    { name: '預約取消', dto: UpdateAppointmentStatusDto, max: 500, body: (reason) => ({ expectedVersion: 1, status: 'CANCELLED', reason }) },
    {
      name: '改期',
      dto: RescheduleAppointmentDto,
      max: 500,
      body: (reason) => ({
        expectedVersion: 1,
        serviceId: '00000000-0000-4000-8000-000000000001',
        slotId: '00000000-0000-4000-8000-000000000002',
        reason,
      }),
    },
  ]

  for (const { name, dto, max, body } of cases) {
    it(`${name}原因：${max} 個 emoji 可以，多 1 個回「原因不可超過 ${max} 字」`, async () => {
      await expect(validate(dto, body(PRAY.repeat(max)))).resolves.toMatchObject({ reason: PRAY.repeat(max) })
      expect(await fieldErrors(dto, body(PRAY.repeat(max + 1)))).toEqual({ reason: [`原因不可超過 ${max} 字`] })
    })
  }
})
