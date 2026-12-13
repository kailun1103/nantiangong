import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common'
import { ThrottlerException } from '@nestjs/throttler'
import { describe, expect, it } from 'vitest'
import { Prisma } from '../../generated/prisma/client'
import { AppError } from './app-error'
import { mapException } from './exception-mapper'
import { JsonTooDeepError, MAX_JSON_DEPTH } from '../http/json-depth'

function prismaError(code: string, cause: Record<string, unknown>): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('database error', {
    code,
    clientVersion: 'test',
    meta: { driverAdapterError: { name: 'DriverAdapterError', cause } },
  })
}

describe('mapException', () => {
  it('AppError 保留 code、狀態與欄位錯誤', () => {
    const mapped = mapException(AppError.validation({ contact: { phone: ['電話格式不正確'] } }))
    expect(mapped).toEqual({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: '輸入資料有誤，請檢查欄位',
      fieldErrors: { contact: { phone: ['電話格式不正確'] } },
    })
    expect(mapException(new AppError('SLOT_FULL'))).toMatchObject({ status: 409, code: 'SLOT_FULL' })
    expect(mapException(new AppError('NOT_FOUND', '找不到此預約'))).toMatchObject({
      status: 404,
      message: '找不到此預約',
    })
  })

  it('Nest HttpException 依狀態對應錯誤碼', () => {
    expect(mapException(new NotFoundException()).code).toBe('NOT_FOUND')
    expect(mapException(new ForbiddenException()).code).toBe('FORBIDDEN')
    expect(mapException(new BadRequestException('Validation failed (uuid is expected)')).code).toBe('BAD_REQUEST')
    expect(mapException(new PayloadTooLargeException()).code).toBe('PAYLOAD_TOO_LARGE')
    expect(mapException(new ThrottlerException())).toMatchObject({ status: 429, code: 'RATE_LIMITED' })
  })

  it('唯一衝突、exclusion、外鍵對應 409 CONFLICT', () => {
    const unique = prismaError('P2002', {
      kind: 'UniqueConstraintViolation',
      originalCode: '23505',
      constraint: { index: 'admin_users_email_normalized_key' },
    })
    expect(mapException(unique)).toMatchObject({ status: 409, code: 'CONFLICT' })

    const exclusion = prismaError('P2039', {
      kind: 'postgres',
      originalCode: '23P01',
      originalMessage: 'conflicting key value violates exclusion constraint "appointment_slots_no_overlap"',
    })
    expect(mapException(exclusion)).toMatchObject({ status: 409, code: 'CONFLICT', message: '時間範圍與既有資料重疊' })

    const foreignKey = prismaError('P2003', { kind: 'ForeignKeyConstraintViolation', originalCode: '23503' })
    expect(mapException(foreignKey)).toMatchObject({ status: 409, code: 'CONFLICT' })
  })

  it('P2025 對應 NOT_FOUND，CHECK 違反對應 VALIDATION_ERROR', () => {
    const notFound = new Prisma.PrismaClientKnownRequestError('No record', { code: 'P2025', clientVersion: 'test' })
    expect(mapException(notFound).code).toBe('NOT_FOUND')
    const check = prismaError('P2039', { kind: 'postgres', originalCode: '23514' })
    expect(mapException(check)).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' })
  })

  it('body-parser 錯誤：JSON 格式錯誤為 400、過大為 413', () => {
    const parseError = Object.assign(new SyntaxError('Unexpected token'), {
      type: 'entity.parse.failed',
      status: 400,
    })
    expect(mapException(parseError)).toMatchObject({ status: 400, code: 'BAD_REQUEST' })
    const tooLarge = Object.assign(new Error('request entity too large'), { type: 'entity.too.large', status: 413 })
    expect(mapException(tooLarge)).toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' })
    // verify 丟出的巢狀過深錯誤（body-parser 會保留 status 與 type）
    const tooDeep = Object.assign(new JsonTooDeepError(MAX_JSON_DEPTH), { body: '[[[' })
    expect(mapException(tooDeep)).toMatchObject({ status: 400, code: 'BAD_REQUEST', message: expect.stringContaining('巢狀') })
  })

  it('未知錯誤回 500 且不帶出原始訊息', () => {
    const mapped = mapException(new Error('SELECT * FROM admin_users WHERE password_hash = ...'))
    expect(mapped).toEqual({
      status: 500,
      code: 'INTERNAL_ERROR',
      message: '系統發生錯誤，請稍後再試',
      fieldErrors: {},
    })
  })

  it('交易衝突與死結回 409 並提示稍後再試；格式錯誤回 400；其他資料庫錯誤回 500', () => {
    const retryMessage = '資料正被其他操作更新，請稍後再試'
    const serialization = prismaError('P2034', { kind: 'TransactionWriteConflict' })
    expect(mapException(serialization)).toMatchObject({ status: 409, code: 'CONFLICT', message: retryMessage })
    const deadlock = prismaError('P2039', { kind: 'postgres', originalCode: '40P01' })
    expect(mapException(deadlock)).toMatchObject({ status: 409, code: 'CONFLICT', message: retryMessage })
    const badText = prismaError('P2039', { kind: 'postgres', originalCode: '22P02' })
    expect(mapException(badText)).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', message: '資料格式不正確' })
    const other = prismaError('P2039', { kind: 'postgres', originalCode: '42P01', originalMessage: 'relation "x" does not exist' })
    expect(mapException(other)).toEqual({ status: 500, code: 'INTERNAL_ERROR', message: '系統發生錯誤，請稍後再試', fieldErrors: {} })
  })

  it('其他 HTTP 狀態：401、409、415、503 各有對應；未列出的 4xx 保留狀態碼、5xx 一律 500', () => {
    expect(mapException(new UnauthorizedException())).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
    expect(mapException(new ConflictException())).toMatchObject({ status: 409, code: 'CONFLICT' })
    expect(mapException(new UnsupportedMediaTypeException())).toMatchObject({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' })
    expect(mapException(new ServiceUnavailableException())).toMatchObject({ status: 503, code: 'DEPENDENCY_UNAVAILABLE' })
    expect(mapException(new HttpException('teapot', 418))).toMatchObject({ status: 418, code: 'BAD_REQUEST' })
    expect(mapException(new HttpException('bad gateway', 502))).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' })
  })

  it('只有 body-parser 的錯誤類型才依其狀態回應；其他帶 type／status 的錯誤或非 Error 一律 500', () => {
    const unsupportedCharset = Object.assign(new Error('unsupported charset'), { type: 'charset.unsupported', status: 415 })
    expect(mapException(unsupportedCharset)).toMatchObject({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' })
    const lookalike = Object.assign(new Error('custom'), { type: 'custom.error', status: 400 })
    expect(mapException(lookalike)).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' })
    expect(mapException('字串錯誤')).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' })
    expect(mapException({ type: 'entity.parse.failed', status: 400 })).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' })
  })

  it('資料庫無法連線回 503', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:55432'), { code: 'ECONNREFUSED' })
    expect(mapException(refused)).toMatchObject({ status: 503, code: 'DEPENDENCY_UNAVAILABLE' })
  })
})
