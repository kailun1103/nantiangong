import { Prisma } from '../../generated/prisma/client'
import type { AdminRole } from '../../generated/prisma/enums'

// 操作紀錄的分類（依 resource_type 與 action 前綴判斷）與角色可見範圍。
// 分類規則依序比對，敏感類（驗證、維護、帳號）排在最前面：只要沾到就歸敏感類，一般管理員看不到。
export const AUDIT_CATEGORIES = [
  'appointment',
  'slot',
  'booking_service',
  'content',
  'media',
  'account',
  'auth',
  'maintenance',
  'other',
] as const

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number]

// 一般管理員只能看可操作的預約／時段／預約服務／內容／媒體；主管看全部
export const ADMIN_VISIBLE_CATEGORIES: readonly AuditCategory[] = ['appointment', 'slot', 'booking_service', 'content', 'media']

interface CategoryRule {
  category: Exclude<AuditCategory, 'other'>
  // action 第一段（「領域.動作」的領域）
  actionPrefixes: readonly string[]
  resourceTypes: readonly string[]
}

export const AUDIT_CATEGORY_RULES: readonly CategoryRule[] = [
  { category: 'auth', actionPrefixes: ['auth', 'session'], resourceTypes: ['auth', 'session', 'admin_session'] },
  {
    category: 'maintenance',
    actionPrefixes: ['maintenance', 'backup', 'restore'],
    resourceTypes: ['maintenance_run', 'maintenance', 'backup', 'restore'],
  },
  {
    category: 'account',
    actionPrefixes: ['admin_user', 'account', 'user', 'invite'],
    resourceTypes: ['admin_user', 'admin_users', 'auth_token', 'account', 'invite'],
  },
  {
    category: 'appointment',
    actionPrefixes: ['appointment'],
    resourceTypes: ['appointment', 'appointments', 'appointment_log', 'appointment_export'],
  },
  // 內部行程屬於時段行事曆，與時段同一類
  {
    category: 'slot',
    actionPrefixes: ['slot', 'internal_schedule'],
    resourceTypes: ['appointment_slot', 'appointment_slots', 'slot', 'slots', 'internal_schedule', 'internal_schedules'],
  },
  { category: 'booking_service', actionPrefixes: ['booking_service'], resourceTypes: ['booking_service', 'booking_services'] },
  {
    category: 'content',
    actionPrefixes: ['content'],
    resourceTypes: ['content_entry', 'content_entries', 'content_revision', 'content'],
  },
  { category: 'media', actionPrefixes: ['media'], resourceTypes: ['media_asset', 'media_assets', 'media_variant', 'media'] },
]

function actionPrefix(action: string): string {
  const index = action.indexOf('.')
  return index === -1 ? action : action.slice(0, index)
}

export function categorizeAudit(resourceType: string, action: string): AuditCategory {
  const prefix = actionPrefix(action)
  const rule = AUDIT_CATEGORY_RULES.find(
    (candidate) => candidate.actionPrefixes.includes(prefix) || candidate.resourceTypes.includes(resourceType),
  )
  return rule?.category ?? 'other'
}

// 與 categorizeAudit 相同規則的 SQL 運算式（參數化），用於查詢時篩選分類
export function auditCategorySql(resourceTypeColumn: Prisma.Sql, actionColumn: Prisma.Sql): Prisma.Sql {
  const branches = AUDIT_CATEGORY_RULES.map(
    (rule) =>
      Prisma.sql`WHEN split_part(${actionColumn}, '.', 1) = ANY(${[...rule.actionPrefixes]}::text[]) OR ${resourceTypeColumn} = ANY(${[...rule.resourceTypes]}::text[]) THEN ${rule.category}::text`,
  )
  return Prisma.sql`(CASE ${Prisma.join(branches, ' ')} ELSE 'other' END)`
}

export function visibleCategories(role: AdminRole): readonly AuditCategory[] {
  return role === 'SUPERVISOR' ? AUDIT_CATEGORIES : ADMIN_VISIBLE_CATEGORIES
}

export function isAuditCategory(value: string): value is AuditCategory {
  return AUDIT_CATEGORIES.some((category) => category === value)
}
