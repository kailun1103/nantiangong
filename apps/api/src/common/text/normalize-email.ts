// email 正規化：去除前後空白、Unicode NFKC、轉小寫；admin_users.email_normalized 一律存此結果
export function normalizeEmail(email: string): string {
  return email.normalize('NFKC').trim().toLowerCase()
}
