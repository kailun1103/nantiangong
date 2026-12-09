import { describe, expect, it, vi } from 'vitest'
import { Prisma } from '../generated/prisma/client'
import { isRetryableTransactionError } from './database-errors'
import { withTransactionRetry } from './transactions'

function driverError(code: string, kind: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('tx failed', {
    code: 'P2034',
    clientVersion: 'test',
    meta: { driverAdapterError: { name: 'DriverAdapterError', cause: { kind, originalCode: code } } },
  })
}

function pgError(code: string): Error {
  return Object.assign(new Error('pg error'), { code, severity: 'ERROR' })
}

describe('withTransactionRetry', () => {
  it('40001／40P01 重試直到成功', async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(driverError('40001', 'TransactionWriteConflict'))
      .mockRejectedValueOnce(pgError('40P01'))
      .mockResolvedValue('done')
    await expect(withTransactionRetry(operation, { baseDelayMs: 1 })).resolves.toBe('done')
    expect(operation).toHaveBeenCalledTimes(3)
  })

  it('超過次數上限後拋出最後的錯誤', async () => {
    const error = pgError('40001')
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(error)
    await expect(withTransactionRetry(operation, { maxAttempts: 2, baseDelayMs: 1 })).rejects.toBe(error)
    expect(operation).toHaveBeenCalledTimes(2)
  })

  it('其他錯誤不重試', async () => {
    const error = pgError('23505')
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(error)
    await expect(withTransactionRetry(operation, { baseDelayMs: 1 })).rejects.toBe(error)
    expect(operation).toHaveBeenCalledTimes(1)
  })

  it('只把 40001／40P01 視為可重試', () => {
    expect(isRetryableTransactionError(pgError('40001'))).toBe(true)
    expect(isRetryableTransactionError(pgError('40P01'))).toBe(true)
    expect(isRetryableTransactionError(pgError('23P01'))).toBe(false)
    expect(isRetryableTransactionError(new Error('boom'))).toBe(false)
  })
})
