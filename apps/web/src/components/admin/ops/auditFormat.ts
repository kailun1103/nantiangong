import { formatAdminDateTime, formatAdminTime } from '../ui/format'
import type { AuditCategory, AuditLog } from '../../../hooks/admin/ops/api'
import { API_KIND_OF, CONTENT_KIND_LABELS, isAnyContentKind } from '../../../pages/admin/content/kinds'
import { FIELD_LABELS as CONTENT_FIELD_LABELS } from '../content/model/fieldLabels'
import { formatBytes, formatDuration } from './maintenanceFormat'
import { ROLE_LABELS } from '../../../lib/auth'

/*
 * 操作紀錄的中文標籤與差異格式化。API 的 action 是「領域.動作」（例如 content.published），
 * 已知的動作用完整標籤，其他以「領域＋動詞」組合；都對不上時顯示原始代碼，不隱藏資訊。
 */

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  appointment: '預約',
  slot: '時段',
  booking_service: '預約服務',
  content: '網站內容',
  media: '照片與媒體',
  account: '帳號',
  auth: '登入驗證',
  maintenance: '維護',
  other: '其他',
}

/** 篩選選單的順序；舊的一般管理員（ADMIN）只會看到前五類 */
export const AUDIT_CATEGORY_ORDER: AuditCategory[] = [
  'appointment',
  'slot',
  'booking_service',
  'content',
  'media',
  'account',
  'auth',
  'maintenance',
  'other',
]

export const ADMIN_AUDIT_CATEGORIES: readonly AuditCategory[] = ['appointment', 'slot', 'booking_service', 'content', 'media']

export function isAuditCategory(value: string): value is AuditCategory {
  return AUDIT_CATEGORY_ORDER.some((category) => category === value)
}

const RESOURCE_LABELS: Record<string, string> = {
  appointment: '預約',
  appointment_slot: '時段',
  internal_schedule: '內部行程',
  booking_service: '預約服務',
  content_entry: '內容',
  content_revision: '內容版本',
  media_asset: '媒體',
  admin_user: '管理員帳號',
  maintenance_run: '維護作業',
}

export function resourceLabel(resourceType: string): string {
  return RESOURCE_LABELS[resourceType] ?? resourceType
}

const ACTION_LABELS: Record<string, string> = {
  'appointment.created': '民眾送出預約申請',
  'appointment.status_changed': '變更預約狀態',
  'appointment.rescheduled': '預約改期',
  'appointment.note_updated': '更新預約內部備註',
  'appointment.data_erased': '刪除預約個人資料',
  'appointment.exported': '匯出預約資料',
  'auth.login': '登入',
  'auth.logout': '登出',
  'auth.logout_all': '登出所有裝置',
  'auth.password_changed': '變更密碼',
  'auth.password_reset': '以連結重設密碼',
  'auth.password_reset_requested': '申請重設密碼',
  'auth.password_reset_mail_failed': '重設密碼信寄送失敗',
  'auth.invite_accepted': '接受邀請並設定密碼',
  'admin_user.bootstrapped': '建立第一位管理員',
  'admin_user.invited': '邀請管理員',
  'admin_user.invite_resent': '重新寄送邀請',
  'admin_user.invite_mail_sent': '邀請信已寄出',
  'admin_user.invite_mail_failed': '邀請信寄送失敗',
  'admin_user.disabled': '停用帳號',
  'admin_user.enabled': '重新啟用帳號',
  'admin_user.role_changed': '變更角色',
  'admin_user.display_name_changed': '變更顯示名稱',
  'admin_user.profile_updated': '更新個人資料',
  'admin_user.sessions_revoked': '撤銷所有登入',
  'content.created': '新增內容',
  'content.duplicated': '複製內容',
  'content.draft_saved': '儲存草稿',
  'content.checkpoint_saved': '建立版本儲存點',
  // 舊流程的送審：已不再使用，保留讓過去的紀錄能正常顯示
  'content.submitted': '送審',
  'content.published': '發布',
  'content.unpublished': '下架',
  'content.archived': '封存',
  'content.unarchived': '取消封存',
  'content.revision_restored': '還原舊版本到草稿',
  'content.reordered': '調整發布排序',
  'content.deleted': '永久刪除內容',
  'media.uploaded': '上傳媒體',
  'media.imported': '匯入媒體',
  'media.updated': '更新媒體資料',
  'media.retried': '重新處理媒體',
  'media.trashed': '移入回收桶',
  'media.restored': '從回收桶還原',
  'media.purged': '永久刪除媒體',
  'media.purge_rejected': '永久刪除被拒',
  'media.purge_files_failed': '永久刪除後檔案清除失敗',
  'slot.created': '新增時段',
  'slot.updated': '更新時段',
  'slot.copied': '複製時段',
  'slot.deleted': '刪除時段',
  'slot.batch_created': '快速排時段',
  'slot.bulk_deleted': '刪除多個時段',
  'internal_schedule.created': '新增內部行程',
  'internal_schedule.updated': '更新內部行程',
  'internal_schedule.deleted': '刪除內部行程',
  'booking_service.updated': '更新服務預約設定',
  'maintenance.backup_succeeded': '備份完成',
  'maintenance.backup_failed': '備份失敗',
  'maintenance.restore_succeeded': '還原完成',
  'maintenance.restore_failed': '還原失敗',
}

const DOMAIN_LABELS: Record<string, string> = {
  appointment: '預約',
  slot: '時段',
  internal_schedule: '內部行程',
  booking_service: '預約服務',
  content: '內容',
  media: '媒體',
  admin_user: '帳號',
  auth: '登入',
  maintenance: '維護',
}

const VERB_LABELS: Record<string, string> = {
  created: '新增',
  updated: '更新',
  deleted: '刪除',
  published: '發布',
  unpublished: '下架',
  archived: '封存',
  restored: '還原',
  trashed: '移入回收桶',
  purged: '永久刪除',
  status_changed: '變更狀態',
  rescheduled: '改期',
  exported: '匯出',
  imported: '匯入',
  uploaded: '上傳',
  submitted: '送審',
  disabled: '停用',
  enabled: '啟用',
  invited: '邀請',
}

/** 動作的中文說明 */
export function actionLabel(action: string): string {
  const known = ACTION_LABELS[action]
  if (known) return known
  const index = action.indexOf('.')
  if (index > 0) {
    const domain = DOMAIN_LABELS[action.slice(0, index)]
    const verb = VERB_LABELS[action.slice(index + 1)]
    if (domain && verb) return `${domain}${verb}`
  }
  return action
}

/*
 * 欄位名稱：與表單上的名稱一致。紀錄的 changes 由各模組自行寫入，欄位清單依 API 盤點
 * （帳號、預約服務、時段、內容、媒體、維護、預約匯出、種子資料）；新加的欄位若漏了標籤，
 * 顯示通用的「其他欄位」，不直接露出程式名稱。
 */
const FIELD_LABELS: Record<string, string> = {
  // 共用
  status: '狀態',
  role: '角色',
  displayName: '顯示名稱',
  title: '名稱',
  name: '名稱',
  slug: '網址代稱',
  code: '代碼',
  source: '來源',
  email: 'Email',
  reason: '原因',
  note: '備註',
  error: '錯誤',
  count: '筆數',
  rowCount: '筆數',
  outcome: '結果',
  // 預約、時段、預約服務
  slot: '時段',
  service: '服務',
  serviceId: '服務',
  serviceIds: '接受服務',
  bookingCode: '預約服務代碼',
  internalNote: '內部備註',
  bookingEnabled: '開放預約',
  specialDateOnly: '僅特殊日期',
  allowMultiSlot: '可連續預約多個時段',
  capacity: '名額',
  isOpen: '開放申請',
  startsAt: '開始',
  endsAt: '結束',
  sourceSlotIds: '來源時段',
  targetDates: '複製到的日期',
  createdSlotIds: '建立的時段',
  failedCount: '未建立筆數',
  // 預約匯出的篩選條件（filters 內的鍵）
  filters: '篩選條件',
  from: '起日',
  to: '迄日',
  overdue: '只看等待逾 24 小時',
  hasKeyword: '含關鍵字搜尋',
  sort: '排序欄位',
  order: '排序方向',
  // 內容
  kind: '內容種類',
  key: '內建項目代號',
  contentEntryId: '對應內容',
  entryId: '對應內容',
  sourceId: '複製來源',
  draftVersion: '草稿版本',
  revisionNo: '版本',
  publishedRevisionNo: '公開版本',
  published: '已發布',
  archived: '封存',
  sortOrder: '排列順序',
  fields: '修改的欄位',
  futureActiveAppointments: '未來有效預約',
  // 媒體
  category: '分類',
  tags: '標籤',
  defaultAlt: '預設替代文字',
  focalX: '焦點位置（左右）',
  focalY: '焦點位置（上下）',
  originalFilename: '原檔名',
  mime: '檔案格式',
  bytes: '檔案大小',
  sourcePath: '匯入來源',
  storageKeys: '儲存的檔案',
  trashedAt: '移入回收桶時間',
  // 維護
  backupName: '備份資料夾',
  safetyBackupName: '還原前備份',
  fileCount: '檔案數',
  totalBytes: '總大小',
  latestMigration: '資料庫版本',
  databaseRestored: '資料庫已還原',
  durationMs: '耗時',
  cleanupProblem: '清理問題',
}

/** 沒有標籤的欄位：不露出程式名稱 */
const UNKNOWN_FIELD_LABEL = '其他欄位'

/** 純技術值，對管理員沒有意義（檔案雜湊），不顯示 */
const HIDDEN_KEYS = new Set(['sha256'])

export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? UNKNOWN_FIELD_LABEL
}

/*
 * 內容欄位（「修改的欄位」的值是 payload 第一層的欄位名）沿用內容表單的名稱。紀錄沒有帶內容種類，
 * 同一個欄位名在各種內容的叫法不同時（例如 name：服務名稱、神明名稱、姓名），改用通用名稱。
 */
const CONTENT_FIELD_NEUTRAL: Record<string, string> = {
  name: '名稱',
  description: '說明',
  image: '照片',
  intro: '介紹',
  tagline: '標語',
  seo: 'SEO',
}

function buildContentFieldLabels(): ReadonlyMap<string, string> {
  const collected = new Map<string, Set<string>>()
  for (const labels of Object.values(CONTENT_FIELD_LABELS)) {
    for (const [path, label] of Object.entries(labels)) {
      if (path.includes('.')) continue
      const set = collected.get(path) ?? new Set<string>()
      set.add(label)
      collected.set(path, set)
    }
  }
  const result = new Map<string, string>()
  for (const [key, set] of collected) {
    const distinct = [...set]
    result.set(key, distinct.length === 1 ? distinct[0] : (CONTENT_FIELD_NEUTRAL[key] ?? distinct.join('／')))
  }
  return result
}

const CONTENT_FIELD_NAMES = buildContentFieldLabels()

export function contentFieldLabel(key: string): string {
  return CONTENT_FIELD_NAMES.get(key) ?? UNKNOWN_FIELD_LABEL
}

/** 內容種類代碼（EVENT 等）→ 後台選單上的名稱 */
const CONTENT_KIND_VALUE_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(API_KIND_OF).flatMap(([urlKind, apiKind]) => (isAnyContentKind(urlKind) ? [[apiKind, CONTENT_KIND_LABELS[urlKind]]] : [])),
)

const VALUE_LABELS: Record<string, string> = {
  PENDING: '待確認',
  CONFIRMED: '已確認',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REJECTED: '不受理',
  ACTIVE: '啟用',
  DISABLED: '停用',
  INVITED: '邀請中',
  ADMIN: ROLE_LABELS.ADMIN,
  SUPERVISOR: ROLE_LABELS.SUPERVISOR,
  DRAFT: '草稿',
  IN_REVIEW: '待審',
  PUBLISHED: '已發布',
  UNPUBLISHED: '已下架',
  ARCHIVED: '已封存',
  READY: '可使用',
  PROCESSING: '處理中',
  FAILED: '處理失敗',
  ...CONTENT_KIND_VALUE_LABELS,
  // 永久刪除被拒的原因（錯誤代碼）
  INVALID_TRANSITION: '目前狀態不能執行此操作',
  EDIT_CONFLICT: '資料已被其他人更新',
  MEDIA_IN_USE: '仍有內容使用這張照片',
  MAINTENANCE_LOCKED: '備份或還原進行中',
  NOT_FOUND: '找不到資料',
}

/** 只在特定欄位才翻譯的值（例如排序欄位的 startsAt），避免把其他欄位的同名字串誤換 */
const KEY_VALUE_LABELS: Record<string, Record<string, string>> = {
  sort: { startsAt: '預約時間', createdAt: '申請時間', updatedAt: '最後更新' },
  order: { asc: '由舊到新', desc: '由新到舊' },
  source: { 'db:seed': '系統初始資料', 'db:seed:demo': '示範資料' },
}

/** 值是 ID 清單的欄位：只顯示個數 */
const ID_LIST_KEYS = new Set(['sourceSlotIds', 'createdSlotIds', 'storageKeys'])
/** 值是單一 ID 的欄位：只顯示前 8 碼 */
const ID_KEYS = new Set(['sourceId', 'contentEntryId', 'entryId'])
const BYTE_KEYS = new Set(['bytes', 'totalBytes'])

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/
const MAX_TEXT = 200

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function truncate(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text
}

/**
 * 單一值的可讀文字：時間換台北、已知代碼換中文、時段顯示起訖；
 * 提供欄位名時依欄位處理 ID、大小、內容欄位名；提供 names 時，服務欄位（含巢狀的篩選條件）換成服務名稱。
 */
export function formatAuditValue(value: unknown, key?: string, names?: AuditNameLookup): string {
  if (value === null || value === undefined || value === '') return '（無）'
  if (key !== undefined) {
    if (names && SERVICE_KEYS.has(key)) {
      const resolved = resolveNames(value, names)
      if (resolved !== value) return formatAuditValue(resolved)
    }
    if (ID_LIST_KEYS.has(key) && Array.isArray(value)) return `${value.length} 個`
    if (ID_KEYS.has(key) && typeof value === 'string') return shortId(value)
    if (BYTE_KEYS.has(key) && typeof value === 'number') return formatBytes(value)
    if (key === 'durationMs' && typeof value === 'number') return formatDuration(value)
    if (key === 'fields' && Array.isArray(value)) {
      if (value.length === 0) return '（無）'
      // 不同欄位可能對到同一個名稱（例如都沒有標籤的「其他欄位」），重複的只列一次
      const labels = value.map((item) => (typeof item === 'string' ? contentFieldLabel(item) : formatAuditValue(item)))
      return [...new Set(labels)].join('、')
    }
    const keyed = typeof value === 'string' ? KEY_VALUE_LABELS[key]?.[value] : undefined
    if (keyed) return keyed
  }
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') {
    if (ISO_INSTANT.test(value)) return formatAdminDateTime(value)
    return VALUE_LABELS[value] ?? truncate(value)
  }
  if (Array.isArray(value)) return value.length === 0 ? '（無）' : value.map((item) => formatAuditValue(item, key, names)).join('、')
  if (isRecord(value)) {
    const { startsAt, endsAt } = value
    if (typeof startsAt === 'string' && typeof endsAt === 'string' && ISO_INSTANT.test(startsAt) && ISO_INSTANT.test(endsAt)) {
      return `${formatAdminDateTime(startsAt)}–${formatAdminTime(endsAt)}`
    }
    return Object.entries(value)
      .filter(([childKey]) => !HIDDEN_KEYS.has(childKey))
      .map(([childKey, child]) => `${fieldLabel(childKey)}：${formatAuditValue(child, childKey, names)}`)
      .join('；')
  }
  return truncate(String(value))
}

export interface ChangeLine {
  key: string
  label: string
  /** 有 from／to 時為變更前後；否則只有 value */
  from?: string
  to?: string
  value?: string
}

/** ID 或代碼對應的顯示名稱（例如預約服務的 id、code → 服務名稱） */
export type AuditNameLookup = ReadonlyMap<string, string>

/** 值是預約服務 id 或代碼的欄位；只換這些欄位，避免把其他欄位的同名字串誤換 */
const SERVICE_KEYS = new Set(['service', 'serviceId', 'serviceIds', 'services'])

function resolveNames(value: unknown, names: AuditNameLookup): unknown {
  if (typeof value === 'string') return names.get(value) ?? value
  if (Array.isArray(value)) {
    const resolved = value.map((item) => resolveNames(item, names))
    return resolved.some((item, index) => item !== value[index]) ? resolved : value
  }
  return value
}

/** 變更前後的格式 { from, to }；只看鍵名，避免把含 from／to 的篩選條件（還有 status 等）誤當成變更前後 */
function isFromTo(value: unknown): value is { from?: unknown; to?: unknown } {
  if (!isRecord(value)) return false
  const keys = Object.keys(value)
  return keys.length > 0 && keys.every((key) => key === 'from' || key === 'to')
}

/** 變更內容轉成逐欄的「欄位：前 → 後」；提供 names 時，服務欄位的 id／代碼改顯示服務名稱 */
export function describeChanges(changes: AuditLog['changes'], names?: AuditNameLookup): ChangeLine[] {
  if (!changes) return []
  return Object.entries(changes)
    .filter(([key]) => !HIDDEN_KEYS.has(key))
    .map(([key, value]) => {
      const label = fieldLabel(key)
      const readable = (raw: unknown) => formatAuditValue(raw, key, names)
      if (isFromTo(value)) {
        return { key, label, from: readable(value.from), to: readable(value.to) }
      }
      return { key, label, value: readable(value) }
    })
}

/** 對象 ID 的短顯示（UUID 只顯示前 8 碼） */
export function shortId(id: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id) ? id.slice(0, 8) : id
}

/** 對象的後台頁面（有詳細頁的才回傳） */
export function resourceHref(resourceType: string, resourceId: string | null): string | null {
  if (!resourceId || !/^[0-9a-f-]{36}$/i.test(resourceId)) return null
  if (resourceType === 'appointment') return `/admin/appointments/${resourceId}`
  if (resourceType === 'appointment_slot') return `/admin/slots/${resourceId}`
  if (resourceType === 'booking_service') return `/admin/booking-services/${resourceId}`
  if (resourceType === 'media_asset') return `/admin/media/${resourceId}`
  return null
}
