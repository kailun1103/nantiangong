import type { D1Database } from '@cloudflare/workers-types'

export interface Env {
  DB: D1Database
  APP_ORIGIN: string
}
export interface Actor {
  role: 'SUPERVISOR' | 'ADMIN'
  id: string
  email: string
  displayName: string
}
export function credit(actor: Actor) {
  return { id: actor.id, displayName: actor.displayName }
}
export function problem(status: number, code: string, message = '無法執行這項操作') {
  return Response.json({ error: { code, message } }, { status })
}
export const notFound = () => problem(404, 'NOT_FOUND', '找不到資料')
export const invalid = (message = '請檢查輸入的內容') => problem(400, 'VALIDATION_ERROR', message)
export const conflict = () => problem(409, 'EDIT_CONFLICT', '資料已由其他人修改，請重新讀取')
export const ok = (data: unknown) => Response.json({ data })
export function pagination(q: URLSearchParams) {
  const page = Math.max(1, Math.trunc(Number(q.get('page'))) || 1)
  const pageSize = Math.min(100, Math.max(1, Math.trunc(Number(q.get('pageSize'))) || 20))
  return { page, pageSize }
}
export function pageOf<T>(list: T[], q: URLSearchParams) {
  const { page, pageSize } = pagination(q)
  return Response.json({ data: list.slice((page - 1) * pageSize, page * pageSize), meta: { page, pageSize, total: list.length } })
}
export const forbidden = () => problem(403, 'FORBIDDEN', '此操作限管理員使用')
// 在檢查跨表引用前讀取，再於同一寫入交易比對，避免檢查後其他人新增引用或變更權限。
export const changeNumber = '(SELECT COALESCE(MAX(id),0) FROM changes)'
export async function generation(db: D1Database) {
  return (await db.prepare('SELECT ' + changeNumber + ' AS n').first<number>('n'))!
}
export const supervisor = "EXISTS(SELECT 1 FROM editors WHERE id=? AND enabled=1 AND role='SUPERVISOR')"
export async function digest(value: BufferSource) {
  const hash = await crypto.subtle.digest('SHA-256', value)
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}
// 必須緊接著資料異動放在同一 D1 batch，樂觀鎖失敗時不寫操作紀錄。
export function audit(db: D1Database, actor: Actor, action: string, target: string, details?: Record<string, unknown>) {
  return db
    .prepare('INSERT INTO changes(actor,action,target,created,details) SELECT ?,?,?,?,? WHERE changes()=1')
    .bind(actor.id, action, target, new Date().toISOString(), details ? JSON.stringify(details) : null)
}
