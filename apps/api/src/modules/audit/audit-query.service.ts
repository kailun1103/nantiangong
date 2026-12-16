import { Injectable } from '@nestjs/common'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { AppError } from '../../common/errors/app-error'
import { toSkipTake } from '../../common/http/pagination.dto'
import { isDateString, taipeiDayRange } from '../../common/time/taipei-time'
import { PrismaService } from '../../database/prisma.service'
import { Prisma } from '../../generated/prisma/client'
import { type AuditCategory, auditCategorySql, isAuditCategory, visibleCategories } from './audit-categories'
import { sanitizeAuditChanges } from './audit-sanitizer'
import type { AuditActorDto, AuditLogDto, AuditLogQueryDto } from './dto/audit-log.dto'

interface UnifiedRow {
  source: string
  id: string
  created_at: Date
  actor_id: string | null
  actor_name: string | null
  resource_type: string
  resource_id: string | null
  action: string
  changes: unknown
  request_id: string | null
  category: string
}

// 操作紀錄查詢：audit_logs 與 appointment_logs 合併成同一條時間軸（預約紀錄不另存聯絡個資）。
// 角色可見範圍在 SQL 內篩選；回傳前再次剔除敏感鍵。
@Injectable()
export class AuditQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser, query: AuditLogQueryDto): Promise<{ items: AuditLogDto[]; total: number }> {
    const categories = this.resolveCategories(user, query.category)
    const unified = this.unifiedSql(query)
    const { skip, take } = toSkipTake(query)
    const categoryFilter = Prisma.sql`u.category = ANY(${[...categories]}::text[])`

    const [rows, countRows] = await Promise.all([
      this.prisma.$queryRaw<UnifiedRow[]>`
        WITH unified AS (${unified})
        SELECT u.*, au.display_name AS actor_name
        FROM unified u LEFT JOIN admin_users au ON au.id = u.actor_id
        WHERE ${categoryFilter}
        ORDER BY u.created_at DESC, u.id DESC
        LIMIT ${take} OFFSET ${skip}`,
      this.prisma.$queryRaw<Array<{ total: bigint }>>`
        WITH unified AS (${unified})
        SELECT count(*) AS total FROM unified u WHERE ${categoryFilter}`,
    ])
    return { items: rows.map(toDto), total: Number(countRows[0]?.total ?? 0n) }
  }

  // 篩選操作者用：出現在可見紀錄中的後台帳號（只回 ID 與顯示名稱）
  async actors(user: AuthenticatedUser): Promise<AuditActorDto[]> {
    const categories = [...visibleCategories(user.role)]
    const category = auditCategorySql(Prisma.sql`a.resource_type`, Prisma.sql`a.action`)
    const includeAppointmentLogs = categories.includes('appointment')
    const rows = await this.prisma.$queryRaw<Array<{ id: string; display_name: string }>>`
      SELECT au.id::text AS id, au.display_name
      FROM admin_users au
      WHERE EXISTS (
          SELECT 1 FROM audit_logs a WHERE a.actor_id = au.id AND ${category} = ANY(${categories}::text[])
        )
        OR (${includeAppointmentLogs}::boolean AND EXISTS (SELECT 1 FROM appointment_logs l WHERE l.actor_id = au.id))
      ORDER BY au.display_name, au.id`
    return rows.map((row) => ({ id: row.id, displayName: row.display_name }))
  }

  private resolveCategories(user: AuthenticatedUser, requested: AuditCategory | undefined): readonly AuditCategory[] {
    const visible = visibleCategories(user.role)
    if (requested === undefined) return visible
    if (!visible.includes(requested)) {
      throw new AppError('FORBIDDEN', '此類紀錄僅限管理員查看')
    }
    return [requested]
  }

  private unifiedSql(query: AuditLogQueryDto): Prisma.Sql {
    const auditWhere: Prisma.Sql[] = [Prisma.sql`TRUE`]
    const logWhere: Prisma.Sql[] = [Prisma.sql`TRUE`]

    const range = dateRange(query.dateFrom, query.dateTo)
    if (range.start !== undefined) {
      auditWhere.push(Prisma.sql`a.created_at >= ${range.start}`)
      logWhere.push(Prisma.sql`l.created_at >= ${range.start}`)
    }
    if (range.end !== undefined) {
      auditWhere.push(Prisma.sql`a.created_at < ${range.end}`)
      logWhere.push(Prisma.sql`l.created_at < ${range.end}`)
    }
    if (query.actorId === 'system') {
      auditWhere.push(Prisma.sql`a.actor_id IS NULL`)
      logWhere.push(Prisma.sql`l.actor_id IS NULL`)
    } else if (query.actorId !== undefined) {
      const actorId = query.actorId.toLowerCase()
      auditWhere.push(Prisma.sql`a.actor_id = ${actorId}::uuid`)
      logWhere.push(Prisma.sql`l.actor_id = ${actorId}::uuid`)
    }
    if (query.resourceType !== undefined) {
      auditWhere.push(Prisma.sql`a.resource_type = ${query.resourceType}`)
      if (query.resourceType !== 'appointment') logWhere.push(Prisma.sql`FALSE`)
    }
    if (query.resourceId !== undefined) {
      auditWhere.push(Prisma.sql`a.resource_id = ${query.resourceId}`)
      logWhere.push(Prisma.sql`l.appointment_id::text = ${query.resourceId.toLowerCase()}`)
    }

    const category = auditCategorySql(Prisma.sql`a.resource_type`, Prisma.sql`a.action`)
    // 預約時間軸：只取狀態、時段、服務差異與原因，不含姓名電話；多時段預約的結束取最後一個時段
    return Prisma.sql`
      SELECT 'audit'::text AS source, a.id::text AS id, a.created_at, a.actor_id, a.resource_type, a.resource_id,
             a.action, a.changes, a.request_id, ${category} AS category
      FROM audit_logs a
      WHERE ${Prisma.join(auditWhere, ' AND ')}
      UNION ALL
      SELECT 'appointment_log'::text, l.id::text, l.created_at, l.actor_id, 'appointment'::text, l.appointment_id::text,
             'appointment.' || lower(l.action::text),
             jsonb_strip_nulls(jsonb_build_object(
               'status', CASE WHEN l.from_status IS NOT NULL OR l.to_status IS NOT NULL
                 THEN jsonb_build_object('from', l.from_status, 'to', l.to_status) END,
               'slot', CASE WHEN l.from_slot_id IS NOT NULL OR l.to_slot_id IS NOT NULL
                 THEN jsonb_build_object(
                   'from', CASE WHEN fs.id IS NOT NULL THEN jsonb_build_object('startsAt', ${isoUtc(Prisma.sql`fs.starts_at`)}, 'endsAt', ${isoUtc(Prisma.sql`COALESCE(fes.ends_at, fs.ends_at)`)}) END,
                   'to', CASE WHEN ts.id IS NOT NULL THEN jsonb_build_object('startsAt', ${isoUtc(Prisma.sql`ts.starts_at`)}, 'endsAt', ${isoUtc(Prisma.sql`COALESCE(tes.ends_at, ts.ends_at)`)}) END
                 ) END,
               'service', CASE WHEN l.from_service_id IS NOT NULL OR l.to_service_id IS NOT NULL
                 THEN jsonb_build_object('from', fsv.code, 'to', tsv.code) END,
               'reason', l.reason
             )),
             NULL::text, 'appointment'::text
      FROM appointment_logs l
      LEFT JOIN appointment_slots fs ON fs.id = l.from_slot_id
      LEFT JOIN appointment_slots ts ON ts.id = l.to_slot_id
      LEFT JOIN appointment_slots fes ON fes.id = l.from_end_slot_id
      LEFT JOIN appointment_slots tes ON tes.id = l.to_end_slot_id
      LEFT JOIN booking_services fsv ON fsv.id = l.from_service_id
      LEFT JOIN booking_services tsv ON tsv.id = l.to_service_id
      WHERE ${Prisma.join(logWhere, ' AND ')}`
  }
}

// timestamptz 轉成與 Date.toISOString() 相同的字串（UTC、毫秒、Z），和 API 其他時間欄位格式一致
function isoUtc(column: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
}

function dateRange(dateFrom: string | undefined, dateTo: string | undefined): { start?: Date; end?: Date } {
  const errors: Record<string, string[]> = {}
  if (dateFrom !== undefined && !isDateString(dateFrom)) errors.dateFrom = ['日期不存在']
  if (dateTo !== undefined && !isDateString(dateTo)) errors.dateTo = ['日期不存在']
  if (Object.keys(errors).length > 0) throw AppError.validation(errors)
  const start = dateFrom === undefined ? undefined : taipeiDayRange(dateFrom).start
  const end = dateTo === undefined ? undefined : taipeiDayRange(dateTo).end
  if (start !== undefined && end !== undefined && start >= end) {
    throw AppError.validation({ dateTo: ['迄日不可早於起日'] })
  }
  return { start, end }
}

function toDto(row: UnifiedRow): AuditLogDto {
  return {
    id: row.id,
    source: row.source === 'appointment_log' ? 'appointment_log' : 'audit',
    category: isAuditCategory(row.category) ? row.category : 'other',
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    action: row.action,
    actor: row.actor_id === null ? null : { id: row.actor_id, displayName: row.actor_name ?? '（已刪除的帳號）' },
    changes: toChangesObject(row.changes),
    requestId: row.request_id,
    createdAt: row.created_at.toISOString(),
  }
}

// 讀出時再剔除一次敏感鍵（舊資料或未經 AuditService 寫入的列也不會外洩）；非物件包成 { value }
function toChangesObject(value: unknown): Record<string, unknown> | null {
  const sanitized = sanitizeAuditChanges(value)
  if (sanitized === undefined) return null
  if (typeof sanitized === 'object' && sanitized !== null && !Array.isArray(sanitized)) {
    const entries = Object.entries(sanitized)
    return entries.length === 0 ? null : Object.fromEntries(entries)
  }
  return { value: sanitized }
}
