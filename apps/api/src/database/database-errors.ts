import { Prisma } from '../generated/prisma/client'

// 從 Prisma（driver adapter）或 pg 錯誤取出 PostgreSQL SQLSTATE 與限制名稱，供 filter 與業務程式判斷
export interface DatabaseErrorInfo {
  // PostgreSQL SQLSTATE，例如 23505（unique）、23P01（exclusion）、40001（serialization）
  sqlState: string | undefined
  // 違反的限制或索引名稱（若能取得）
  constraint: string | undefined
  // Prisma 錯誤碼，例如 P2002、P2025
  prismaCode: string | undefined
}

export const SQLSTATE = {
  uniqueViolation: '23505',
  foreignKeyViolation: '23503',
  restrictViolation: '23001',
  notNullViolation: '23502',
  checkViolation: '23514',
  exclusionViolation: '23P01',
  serializationFailure: '40001',
  deadlockDetected: '40P01',
  invalidTextRepresentation: '22P02',
} as const

// driver adapter 的錯誤種類對應回 SQLSTATE（adapter 未附原始代碼時使用）
const KIND_TO_SQLSTATE: Readonly<Record<string, string>> = {
  UniqueConstraintViolation: SQLSTATE.uniqueViolation,
  ForeignKeyConstraintViolation: SQLSTATE.foreignKeyViolation,
  RestrictViolation: SQLSTATE.restrictViolation,
  NullConstraintViolation: SQLSTATE.notNullViolation,
  TransactionWriteConflict: SQLSTATE.serializationFailure,
}

// Prisma 錯誤碼對應回 SQLSTATE（沒有 driver adapter 細節時使用）
const PRISMA_CODE_TO_SQLSTATE: Readonly<Record<string, string>> = {
  P2002: SQLSTATE.uniqueViolation,
  P2003: SQLSTATE.foreignKeyViolation,
  P2011: SQLSTATE.notNullViolation,
  P2034: SQLSTATE.serializationFailure,
}

const CONNECTION_PRISMA_CODES = new Set(['P1000', 'P1001', 'P1002', 'P1003', 'P1008', 'P1010', 'P1011', 'P1017'])
const CONNECTION_ERROR_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EPIPE'])

export function getDatabaseErrorInfo(error: unknown): DatabaseErrorInfo | undefined {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const cause = readDriverAdapterCause(error.meta?.driverAdapterError)
    const kind = readString(cause, 'kind')
    const originalCode = readString(cause, 'originalCode') ?? readString(cause, 'code')
    const message = readString(cause, 'originalMessage') ?? readString(cause, 'message') ?? error.message
    const sqlState =
      (originalCode !== undefined && isSqlState(originalCode) ? originalCode : undefined) ??
      (kind !== undefined ? KIND_TO_SQLSTATE[kind] : undefined) ??
      PRISMA_CODE_TO_SQLSTATE[error.code]
    return {
      sqlState,
      constraint: readConstraint(cause) ?? constraintFromMessage(message),
      prismaCode: error.code,
    }
  }
  if (isPgDatabaseError(error)) {
    return {
      sqlState: error.code,
      constraint: error.constraint ?? constraintFromMessage(error.message),
      prismaCode: undefined,
    }
  }
  return undefined
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  return matches(error, SQLSTATE.uniqueViolation, constraint)
}

// 例：appointment_slots_no_overlap（時段重疊）
export function isExclusionViolation(error: unknown, constraint?: string): boolean {
  return matches(error, SQLSTATE.exclusionViolation, constraint)
}

export function isForeignKeyViolation(error: unknown, constraint?: string): boolean {
  return matches(error, SQLSTATE.foreignKeyViolation, constraint) || matches(error, SQLSTATE.restrictViolation, constraint)
}

export function isCheckViolation(error: unknown, constraint?: string): boolean {
  return matches(error, SQLSTATE.checkViolation, constraint)
}

// 只有序列化失敗（40001）與死鎖（40P01）可以安全重試整個交易
export function isRetryableTransactionError(error: unknown): boolean {
  const info = getDatabaseErrorInfo(error)
  return info?.sqlState === SQLSTATE.serializationFailure || info?.sqlState === SQLSTATE.deadlockDetected
}

export function isRecordNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025'
}

// 資料庫無法連線（服務未啟動、網路中斷、認證失敗等）
export function isDatabaseUnavailableError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return CONNECTION_PRISMA_CODES.has(error.code)
  if (error instanceof Prisma.PrismaClientInitializationError) return true
  if (isRecord(error) && typeof error.code === 'string' && CONNECTION_ERROR_CODES.has(error.code)) return true
  if (error instanceof AggregateError) return error.errors.some((inner) => isDatabaseUnavailableError(inner))
  return false
}

function matches(error: unknown, sqlState: string, constraint: string | undefined): boolean {
  const info = getDatabaseErrorInfo(error)
  if (info?.sqlState !== sqlState) return false
  return constraint === undefined || info.constraint === constraint
}

interface PgDatabaseErrorLike {
  code: string
  message: string
  severity: string
  constraint: string | undefined
}

function isPgDatabaseError(error: unknown): error is PgDatabaseErrorLike {
  if (!(error instanceof Error) || !isRecord(error)) return false
  return (
    typeof error.code === 'string' &&
    isSqlState(error.code) &&
    typeof error.severity === 'string' &&
    (error.constraint === undefined || typeof error.constraint === 'string')
  )
}

function readDriverAdapterCause(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined
  return isRecord(value.cause) ? value.cause : undefined
}

function readConstraint(cause: Record<string, unknown> | undefined): string | undefined {
  if (cause === undefined) return undefined
  const constraint = cause.constraint
  if (!isRecord(constraint)) return undefined
  return typeof constraint.index === 'string' ? constraint.index : undefined
}

function readString(record: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = record?.[key]
  return typeof value === 'string' ? value : undefined
}

// PostgreSQL 訊息格式：... violates exclusion constraint "appointment_slots_no_overlap"
function constraintFromMessage(message: string | undefined): string | undefined {
  return message?.match(/constraint "([^"]+)"/)?.[1]
}

function isSqlState(value: string): boolean {
  return /^[0-9A-Z]{5}$/.test(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
