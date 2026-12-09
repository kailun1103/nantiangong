import { Type } from 'class-transformer'
import { IsArray, IsInt, IsString, Min, MinLength, ValidateNested } from 'class-validator'
import { describe, expect, it } from 'vitest'
import { AppError } from '../errors/app-error'
import { createValidationPipe } from './validation'

class ContactDto {
  @IsString({ message: '請輸入電話' })
  @MinLength(8, { message: '電話至少 8 碼' })
  phone!: string
}

class ItemDto {
  @IsInt({ message: '數量必須是整數' })
  @Min(1, { message: '數量至少 1' })
  quantity!: number
}

class SampleDto {
  @IsString({ message: '請輸入姓名' })
  name!: string

  @ValidateNested()
  @Type(() => ContactDto)
  contact!: ContactDto

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items!: ItemDto[]
}

async function validate(value: unknown): Promise<unknown> {
  return createValidationPipe().transform(value, { type: 'body', metatype: SampleDto })
}

async function captureAppError(value: unknown): Promise<AppError> {
  try {
    await validate(value)
  } catch (error) {
    if (error instanceof AppError) return error
    throw error
  }
  throw new Error('預期驗證失敗')
}

describe('createValidationPipe', () => {
  it('通過驗證時轉成 DTO 實例', async () => {
    const result = await validate({ name: '王小明', contact: { phone: '0912345678' }, items: [{ quantity: 2 }] })
    expect(result).toBeInstanceOf(SampleDto)
  })

  it('巢狀物件與陣列錯誤轉成巢狀 fieldErrors', async () => {
    const error = await captureAppError({ name: 1, contact: { phone: '123' }, items: [{ quantity: 1 }, { quantity: 0 }] })
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.status).toBe(400)
    expect(error.fieldErrors).toEqual({
      name: ['請輸入姓名'],
      contact: { phone: ['電話至少 8 碼'] },
      items: { '1': { quantity: ['數量至少 1'] } },
    })
  })

  it('未宣告欄位回報為不允許的欄位', async () => {
    const error = await captureAppError({
      name: '王小明',
      contact: { phone: '0912345678' },
      items: [],
      isAdmin: true,
    })
    expect(error.fieldErrors).toEqual({ isAdmin: ['不允許的欄位'] })
  })
})
