import { ParseUUIDPipe } from '@nestjs/common'
import { Transform } from 'class-transformer'
import { ValidateBy, type ValidationOptions } from 'class-validator'
import { AppError } from '../../common/errors/app-error'
import { isDateString } from '../../common/time/taipei-time'

// 預約領域 DTO 共用的驗證與轉換 decorator

const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

// 台北曆日 YYYY-MM-DD（排除 2026-02-30 這類不存在的日期）
export function IsCalendarDate(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isCalendarDate',
      validator: { validate: (value: unknown) => typeof value === 'string' && isDateString(value) },
    },
    { message: '日期格式必須是 YYYY-MM-DD', ...options },
  )
}

// 台北時間 HH:mm（00:00–23:59）
export function IsClockTime(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isClockTime',
      validator: { validate: (value: unknown) => typeof value === 'string' && CLOCK_TIME_PATTERN.test(value) },
    },
    { message: '時間格式必須是 HH:mm', ...options },
  )
}

export function isClockTime(value: string): boolean {
  return CLOCK_TIME_PATTERN.test(value)
}

// 字串去除前後空白；非字串原樣保留交給型別驗證
export function Trim(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
}

// 選填文字：去除前後空白，空字串視為 null
export function TrimToNull(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  })
}

// query string 的 'true'／'false' 轉成 boolean；其他值原樣保留，交給 IsBoolean 回報錯誤
export function QueryBoolean(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true
    if (value === 'false') return false
    return value
  })
}

// 路徑參數 :id 必須是 UUID；格式不符視為找不到資料
export function uuidParamPipe(message = '找不到指定的資料'): ParseUUIDPipe {
  return new ParseUUIDPipe({ exceptionFactory: () => new AppError('NOT_FOUND', message) })
}
