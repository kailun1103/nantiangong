import type { Prisma } from '../../generated/prisma/client'

// 稽核差異不得包含密碼、Token、Cookie、Session 等敏感資料；鍵名符合即整個剔除（不分大小寫、含部分字串）
const SENSITIVE_KEY_PATTERN = /password|passwd|secret|token|cookie|session|authorization|credential|api[-_]?key/i

const MAX_DEPTH = 10

export function isSensitiveAuditKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key)
}

// 轉成可存入 JSONB 的值並剔除敏感鍵；回傳 undefined 代表沒有可記錄的內容
export function sanitizeAuditChanges(value: unknown): Prisma.InputJsonValue | undefined {
  const sanitized = sanitizeValue(value, 0, new WeakSet<object>())
  return sanitized === null ? undefined : sanitized
}

function sanitizeValue(value: unknown, depth: number, seen: WeakSet<object>): Prisma.InputJsonValue | null | undefined {
  if (value === null) return null
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value
    case 'number':
      return Number.isFinite(value) ? value : null
    case 'bigint':
      return value.toString()
    case 'undefined':
    case 'function':
    case 'symbol':
      return undefined
    default:
      break
  }
  if (typeof value !== 'object') return undefined
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (depth >= MAX_DEPTH) return '[MaxDepth]'
  if (seen.has(value)) return '[Circular]'
  seen.add(value)

  if (Array.isArray(value)) {
    const items: Array<Prisma.InputJsonValue | null> = value.map((item) => sanitizeValue(item, depth + 1, seen) ?? null)
    seen.delete(value)
    return items
  }

  const result: Record<string, Prisma.InputJsonValue | null> = {}
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveAuditKey(key)) continue
    const sanitized = sanitizeValue(child, depth + 1, seen)
    if (sanitized !== undefined) result[key] = sanitized
  }
  seen.delete(value)
  return result
}
