import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../database/prisma.service'
import type { TransactionClient } from '../../database/transactions'
import { sanitizeAuditChanges } from './audit-sanitizer'

export interface AuditRecordInput {
  // 後台操作者；系統或公開操作為 null
  actorId: string | null
  // 資源種類，例如 'appointment'、'content_entry'、'admin_user'
  resourceType: string
  resourceId: string | null
  // 動作，建議「資源.動作」，例如 'appointment.status_changed'
  action: string
  // 變更欄位與必要差異；敏感鍵會自動剔除
  changes?: unknown
  requestId?: string | null
}

export interface AuditActor {
  id: string
  displayName: string
}

// 稽核紀錄寫入。可傳入交易 client，與業務變更同交易提交：
//   await runInTransaction(this.prisma, async (tx) => { ...; await this.audit.record({...}, tx) })
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditRecordInput, tx?: TransactionClient): Promise<void> {
    const client = tx ?? this.prisma
    const changes = sanitizeAuditChanges(input.changes)
    await client.auditLog.create({
      data: {
        actorId: input.actorId,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        action: input.action,
        requestId: input.requestId ?? null,
        ...(changes === undefined ? {} : { changes }),
      },
    })
  }

  // 各資源最近一次指定動作的操作者，供詳細頁顯示「最後更新者」。
  // 沒有紀錄的資源不在結果內；系統或初始化資料寫入（actor 為 null）的紀錄對應 null
  async latestActors(
    resourceType: string,
    resourceIds: readonly string[],
    actions: readonly string[],
    client: PrismaService | TransactionClient = this.prisma,
  ): Promise<Map<string, AuditActor | null>> {
    const result = new Map<string, AuditActor | null>()
    if (resourceIds.length === 0 || actions.length === 0) return result
    const rows = await client.auditLog.findMany({
      where: { resourceType, resourceId: { in: [...resourceIds] }, action: { in: [...actions] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { resourceId: true, actor: { select: { id: true, displayName: true } } },
    })
    for (const row of rows) {
      if (row.resourceId === null || result.has(row.resourceId)) continue
      result.set(row.resourceId, row.actor)
    }
    return result
  }
}
