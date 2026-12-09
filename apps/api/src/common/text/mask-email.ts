// 稽核紀錄等不需要完整 email 的地方使用：保留第一個字元與網域，其餘遮蔽（alice@example.com → a***@example.com）
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at <= 0) return '***'
  const first = Array.from(email.slice(0, at))[0] ?? ''
  return `${first}***${email.slice(at)}`
}
