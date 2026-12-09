import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

// 產生安全亂數 token（base64url）；預設 32 bytes ≈ 43 字元。用於邀請、重設密碼、CSRF 等
export function generateSecureToken(byteLength: number = 32): string {
  if (!Number.isInteger(byteLength) || byteLength < 16) throw new RangeError('token 至少需要 16 bytes')
  return randomBytes(byteLength).toString('base64url')
}

// 資料庫只存 token 的 SHA-256（hex），查詢時以同一函式計算後比對
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

// 固定時間比較兩個字串；先各自雜湊成等長 digest，長度不同也不會提早返回
export function timingSafeEqualString(a: string, b: string): boolean {
  const digestA = createHash('sha256').update(a, 'utf8').digest()
  const digestB = createHash('sha256').update(b, 'utf8').digest()
  return timingSafeEqual(digestA, digestB) && a.length === b.length
}
