import { registerDecorator, type ValidationOptions } from 'class-validator'
import { isDateString } from '../../../common/time/taipei-time'
import { isHttpsUrl } from '../validation/links'

function simpleDecorator(name: string, check: (value: unknown) => boolean, fallbackMessage: string) {
  return (options?: ValidationOptions): PropertyDecorator =>
    (target: object, propertyName: string | symbol) => {
      registerDecorator({
        name,
        target: target.constructor,
        propertyName: String(propertyName),
        options: { message: fallbackMessage, ...options },
        validator: { validate: check },
      })
    }
}

// 有效的曆日 YYYY-MM-DD（排除 2026-02-30 等不存在的日期）
export const IsCalendarDate = simpleDecorator(
  'isCalendarDate',
  (value) => typeof value === 'string' && isDateString(value),
  '日期必須是有效的 YYYY-MM-DD',
)

// https 外部網址
export const IsHttpsUrlValue = simpleDecorator(
  'isHttpsUrlValue',
  (value) => typeof value === 'string' && isHttpsUrl(value),
  '必須是 https 開頭的網址',
)
