import { randomBytes } from 'node:crypto'

/*
 * 每個測試產生唯一的 Email／姓名／代稱，平行執行與重跑都不會撞資料。
 * 尾碼 = 時間（36 進位）＋ worker 編號 ＋ 隨機值 ＋ 序號，只含小寫英數字。
 */

export const E2E_EMAIL_DOMAIN = 'e2e.nantiangong.test'

export interface UniqueFactory {
  /** 例：e2e-supervisor-mf3k2a-w1-9c4e-1@e2e.nantiangong.test */
  email(label?: string): string
  /** 例：測試主管 mf3k2a-w1-9c4e-2 */
  name(label?: string): string
  /** slug 等英數識別碼，例：e2e-event-mf3k2a-w1-9c4e-3 */
  slug(label?: string): string
  /** 本次測試共用的尾碼，方便用 like 查詢這個測試建立的資料 */
  readonly suffix: string
}

export function createUniqueFactory(workerIndex: number): UniqueFactory {
  const suffix = `${Date.now().toString(36)}-w${workerIndex}-${randomBytes(2).toString('hex')}`
  let sequence = 0
  const next = () => `${suffix}-${++sequence}`
  return {
    suffix,
    email: (label = 'user') => `e2e-${sanitize(label)}-${next()}@${E2E_EMAIL_DOMAIN}`,
    name: (label = '測試人員') => `${label} ${next()}`,
    slug: (label = 'item') => `e2e-${sanitize(label)}-${next()}`,
  }
}

function sanitize(label: string): string {
  const cleaned = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return cleaned || 'x'
}
