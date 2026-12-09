import { setTimeout as delay } from 'node:timers/promises'
import { Prisma, type PrismaClient } from '../generated/prisma/client'
import { isRetryableTransactionError } from './database-errors'

export type TransactionClient = Prisma.TransactionClient
export type TransactionIsolationLevel = Prisma.TransactionIsolationLevel
export const IsolationLevel = Prisma.TransactionIsolationLevel

export interface TransactionOptions {
  // 預設 ReadCommitted（PostgreSQL 預設）；需要可序列化時傳 IsolationLevel.Serializable
  isolationLevel?: TransactionIsolationLevel
  // 交易最長執行時間，預設 10 秒
  timeoutMs?: number
  // 等待取得連線的最長時間，預設 5 秒
  maxWaitMs?: number
}

export interface RetryOptions {
  // 含第一次在內的最多嘗試次數，預設 3
  maxAttempts?: number
  // 退避基準毫秒，第 n 次重試等待 base * 2^(n-1) 加隨機抖動，預設 25
  baseDelayMs?: number
  onRetry?: (error: unknown, attempt: number) => void
}

type TransactionCapable = Pick<PrismaClient, '$transaction'>

// 在單一互動式交易內執行；fn 內所有查詢都要用傳入的 tx
// 用法：await runInTransaction(this.prisma, async (tx) => { ... })
export function runInTransaction<T>(
  prisma: TransactionCapable,
  fn: (tx: TransactionClient) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  return prisma.$transaction(fn, {
    isolationLevel: options.isolationLevel ?? IsolationLevel.ReadCommitted,
    timeout: options.timeoutMs ?? 10_000,
    maxWait: options.maxWaitMs ?? 5_000,
  })
}

// 只對 40001（serialization failure）與 40P01（deadlock）做有限次重試；
// 驗證錯誤、業務錯誤（AppError）與其他資料庫錯誤一律直接拋出，不盲目重試
export async function withTransactionRetry<T>(operation: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3
  const baseDelayMs = options.baseDelayMs ?? 25
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      if (attempt >= maxAttempts || !isRetryableTransactionError(error)) throw error
      options.onRetry?.(error, attempt)
      const backoff = baseDelayMs * 2 ** (attempt - 1)
      await delay(backoff + Math.floor(Math.random() * baseDelayMs))
    }
  }
}

// 交易＋可重試：整個交易失敗才重跑 fn，因此 fn 內不可有交易外的副作用（例如寄信）
// 用法：await runInTransactionWithRetry(this.prisma, async (tx) => { ... }, { isolationLevel: IsolationLevel.Serializable })
export function runInTransactionWithRetry<T>(
  prisma: TransactionCapable,
  fn: (tx: TransactionClient) => Promise<T>,
  options: TransactionOptions & { retry?: RetryOptions } = {},
): Promise<T> {
  const { retry, ...transactionOptions } = options
  return withTransactionRetry(() => runInTransaction(prisma, fn, transactionOptions), retry)
}
