import { ValidationPipe, type ValidationError } from '@nestjs/common'
import { AppError, type FieldErrors } from '../errors/app-error'

// forbidNonWhitelisted 產生的英文訊息改成中文；其他訊息請在 DTO decorator 以 { message: '…' } 撰寫
const CONSTRAINT_MESSAGES: Readonly<Record<string, string>> = {
  whitelistValidation: '不允許的欄位',
}

// class-validator 的錯誤樹轉成巢狀 fieldErrors；陣列元素以索引為鍵，例如 { items: { '0': { name: [...] } } }
export function toFieldErrors(errors: readonly ValidationError[]): FieldErrors {
  const result: FieldErrors = {}
  for (const error of errors) {
    const messages = Object.entries(error.constraints ?? {}).map(
      ([constraint, message]) => CONSTRAINT_MESSAGES[constraint] ?? message,
    )
    if (messages.length > 0) {
      result[error.property] = messages
      continue
    }
    const children = error.children ?? []
    if (children.length > 0) {
      const nested = toFieldErrors(children)
      if (Object.keys(nested).length > 0) result[error.property] = nested
    }
  }
  return result
}

// 全域 ValidationPipe：去除未宣告欄位並回報、依 DTO 轉型，錯誤統一為 VALIDATION_ERROR
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
    exceptionFactory: (errors: ValidationError[]) => AppError.validation(toFieldErrors(errors)),
  })
}
