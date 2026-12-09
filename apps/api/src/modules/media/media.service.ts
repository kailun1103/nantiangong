import { Injectable, Logger } from '@nestjs/common'
import type { Readable } from 'node:stream'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { AppError } from '../../common/errors/app-error'
import { toSkipTake } from '../../common/http/pagination.dto'
import type { PaginationMeta } from '../../common/http/responses'
import { isForeignKeyViolation } from '../../database/database-errors'
import { lockRowForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransaction, type TransactionClient } from '../../database/transactions'
import { Prisma } from '../../generated/prisma/client'
import { MediaStatus } from '../../generated/prisma/enums'
import { AuditService } from '../audit/audit.service'
import { assertNoMaintenanceInProgress } from '../ops/maintenance-lock'
import type {
  ListMediaQueryDto,
  MediaDetailDto,
  MediaFacetsDto,
  MediaListItemDto,
  MediaUsageDto,
  UpdateMediaDto,
} from './dto/media.dto'
import { DEFAULT_MEDIA_CATEGORIES, MEDIA_AUDIT_RESOURCE, MEDIA_EDIT_ACTIONS, UNCATEGORIZED } from './media.constants'
import {
  canRetryProcessing,
  mediaDetailInclude,
  mediaListInclude,
  originalDownloadFilename,
  toMediaDetailDto,
  toMediaListItemDto,
} from './media.mapper'
import { contentEditPath, contentEntryTitle, contentKindLabel } from './media-usage'
import { MediaStorage } from './storage/media-storage'

interface ActorContext {
  user: AuthenticatedUser
  requestId: string
}

type FieldChange = { from: unknown; to: unknown }

// 媒體庫的查詢、metadata 編輯、回收／還原／永久刪除
@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: MediaStorage,
  ) {}

  async list(query: ListMediaQueryDto): Promise<{ items: MediaListItemDto[]; meta: PaginationMeta }> {
    const where = buildListWhere(query)
    const direction = query.order ?? (query.sort === 'title' ? 'asc' : 'desc')
    const sortKey = query.sort ?? 'createdAt'
    const orderBy: Prisma.MediaAssetOrderByWithRelationInput[] = [{ [sortKey]: direction }, { id: direction }]
    const [rows, total] = await Promise.all([
      this.prisma.mediaAsset.findMany({ where, orderBy, include: mediaListInclude, ...toSkipTake(query) }),
      this.prisma.mediaAsset.count({ where }),
    ])
    const now = new Date()
    return {
      items: rows.map((row) => toMediaListItemDto(row, now)),
      meta: { page: query.page, pageSize: query.pageSize, total },
    }
  }

  async getDetail(id: string): Promise<MediaDetailDto> {
    const [row, lastEdit] = await Promise.all([
      this.prisma.mediaAsset.findUnique({ where: { id }, include: mediaDetailInclude }),
      // 最後更新者：取此媒體最近一筆實際變更的操作紀錄（媒體表本身不存更新者）
      this.prisma.auditLog.findFirst({
        where: { resourceType: MEDIA_AUDIT_RESOURCE, resourceId: id, action: { in: [...MEDIA_EDIT_ACTIONS] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { actor: { select: { id: true, displayName: true } } },
      }),
    ])
    if (row === null) throw new AppError('NOT_FOUND', '找不到此媒體')
    return toMediaDetailDto(row, lastEdit?.actor ?? null)
  }

  async facets(): Promise<MediaFacetsDto> {
    const [categoryRows, tagRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ category: string }>>`
        SELECT DISTINCT "category" FROM "media_assets" WHERE "category" IS NOT NULL AND "category" <> '' ORDER BY "category" LIMIT 200`,
      this.prisma.$queryRaw<Array<{ tag: string }>>`
        SELECT DISTINCT "tag" FROM (SELECT unnest("tags") AS "tag" FROM "media_assets") AS "t" WHERE "tag" <> '' ORDER BY "tag" LIMIT 500`,
    ])
    const categories: string[] = [...DEFAULT_MEDIA_CATEGORIES]
    for (const row of categoryRows) if (!categories.includes(row.category)) categories.push(row.category)
    return { categories, tags: tagRows.map((row) => row.tag) }
  }

  async usages(id: string): Promise<MediaUsageDto[]> {
    await this.assertExists(id)
    const refs = await this.prisma.contentMediaRef.findMany({
      where: { mediaId: id },
      include: {
        entry: { select: { id: true, kind: true, slug: true, draftPayload: true, publishedRevisionId: true } },
        revision: { select: { revisionNo: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    })
    return refs.map((ref) => ({
      id: ref.id,
      entryId: ref.entryId,
      kind: ref.entry.kind,
      kindLabel: contentKindLabel(ref.entry.kind),
      entryTitle: contentEntryTitle(ref.entry.kind, ref.entry.slug, ref.entry.draftPayload),
      fieldPath: ref.fieldPath,
      scope: ref.scope,
      revisionId: ref.revisionId,
      revisionNo: ref.revision?.revisionNo ?? null,
      isPublished: ref.scope === 'REVISION' && ref.revisionId !== null && ref.revisionId === ref.entry.publishedRevisionId,
      editPath: contentEditPath(ref.entry.kind, ref.entryId),
    }))
  }

  // 原檔（僅登入者，由 controller 保證）；下載檔名的副檔名依實際格式
  async openOriginal(id: string): Promise<{ stream: Readable; size: number; mime: string; filename: string }> {
    const row = await this.prisma.mediaAsset.findUnique({
      where: { id },
      select: { storageKey: true, mime: true, originalFilename: true },
    })
    if (row === null) throw new AppError('NOT_FOUND', '找不到此媒體')
    const file = await this.storage.openRead(row.storageKey)
    if (file === null) {
      this.logger.error(`媒體原檔遺失：${id}（${row.storageKey}）`)
      throw new AppError('NOT_FOUND', '找不到原檔')
    }
    return { ...file, mime: row.mime, filename: originalDownloadFilename(row.originalFilename, row.mime) }
  }

  async update(id: string, dto: UpdateMediaDto, actor: ActorContext): Promise<MediaDetailDto> {
    await runInTransaction(this.prisma, async (tx) => {
      if (!(await lockRowForUpdate(tx, 'media_assets', id))) throw new AppError('NOT_FOUND', '找不到此媒體')
      const current = await tx.mediaAsset.findUniqueOrThrow({ where: { id } })
      if (current.version !== dto.expectedVersion) {
        throw new AppError('EDIT_CONFLICT', '此媒體已被其他人更新，請重新載入後再編輯')
      }
      const data: Prisma.MediaAssetUpdateInput = {}
      const changes: Record<string, FieldChange> = {}
      if (dto.title !== undefined && dto.title !== current.title) {
        changes.title = { from: current.title, to: dto.title }
        data.title = dto.title
      }
      if (dto.defaultAlt !== undefined && dto.defaultAlt !== current.defaultAlt) {
        changes.defaultAlt = { from: current.defaultAlt, to: dto.defaultAlt }
        data.defaultAlt = dto.defaultAlt
      }
      if (dto.focalX !== undefined && dto.focalX !== current.focalX) {
        changes.focalX = { from: current.focalX, to: dto.focalX }
        data.focalX = dto.focalX
      }
      if (dto.focalY !== undefined && dto.focalY !== current.focalY) {
        changes.focalY = { from: current.focalY, to: dto.focalY }
        data.focalY = dto.focalY
      }
      if (dto.category !== undefined) {
        const next = dto.category === '' ? UNCATEGORIZED : dto.category
        if (next !== current.category) {
          changes.category = { from: current.category, to: next }
          data.category = next
        }
      }
      if (dto.tags !== undefined) {
        const next = normalizeTags(dto.tags)
        if (next.join('\u0000') !== current.tags.join('\u0000')) {
          changes.tags = { from: current.tags, to: next }
          data.tags = next
        }
      }
      if (Object.keys(changes).length === 0) return
      await tx.mediaAsset.update({ where: { id }, data: { ...data, version: { increment: 1 } } })
      await this.recordAudit(tx, actor, id, 'media.updated', changes)
    })
    return this.getDetail(id)
  }

  // 移入回收桶：鎖定媒體後在鎖內檢查引用（任何草稿或版本引用都拒絕）
  async trash(id: string, actor: ActorContext): Promise<MediaDetailDto> {
    await runInTransaction(this.prisma, async (tx) => {
      const current = await this.lockAndLoad(tx, id)
      if (current.trashedAt !== null) return
      await this.assertNotReferenced(tx, id)
      const trashedAt = new Date()
      await tx.mediaAsset.update({ where: { id }, data: { trashedAt, version: { increment: 1 } } })
      await this.recordAudit(tx, actor, id, 'media.trashed', { trashedAt: { from: null, to: trashedAt.toISOString() } })
    })
    return this.getDetail(id)
  }

  async restore(id: string, actor: ActorContext): Promise<MediaDetailDto> {
    await runInTransaction(this.prisma, async (tx) => {
      const current = await this.lockAndLoad(tx, id)
      if (current.trashedAt === null) return
      await tx.mediaAsset.update({ where: { id }, data: { trashedAt: null, version: { increment: 1 } } })
      await this.recordAudit(tx, actor, id, 'media.restored', {
        trashedAt: { from: current.trashedAt.toISOString(), to: null },
      })
    })
    return this.getDetail(id)
  }

  // 永久刪除：維護鎖 → 鎖定媒體 → 鎖內檢查狀態與引用 → 刪除資料列並提交 → 依 storage key 逐一刪檔。
  // 只刪除這筆資料記錄的 key，重試或失敗都不會動到其他檔案；成功與失敗都留稽核紀錄
  async purge(id: string, actor: ActorContext): Promise<void> {
    let keys: string[]
    try {
      keys = await runInTransaction(this.prisma, async (tx) => {
        await assertNoMaintenanceInProgress(tx)
        const current = await this.lockAndLoad(tx, id)
        if (current.trashedAt === null) {
          throw new AppError('INVALID_TRANSITION', '請先將媒體移到回收桶，再永久刪除')
        }
        if (current.status === MediaStatus.PROCESSING && !canRetryProcessing(current)) {
          throw new AppError('INVALID_TRANSITION', '媒體處理中，請等處理完成後再刪除')
        }
        await this.assertNotReferenced(tx, id)
        const variants = await tx.mediaVariant.findMany({ where: { mediaId: id }, select: { storageKey: true } })
        const storageKeys = [current.storageKey, ...variants.map((variant) => variant.storageKey)]
        try {
          await tx.mediaAsset.delete({ where: { id } })
        } catch (error) {
          // 理論上已在鎖內檢查；外鍵仍擋下時代表有引用
          if (isForeignKeyViolation(error)) throw new AppError('MEDIA_IN_USE', { cause: error })
          throw error
        }
        await this.recordAudit(tx, actor, id, 'media.purged', {
          title: { from: current.title, to: null },
          originalFilename: { from: current.originalFilename, to: null },
          sha256: { from: current.sha256, to: null },
          storageKeys: { from: storageKeys, to: null },
        })
        return storageKeys
      })
    } catch (error) {
      if (error instanceof AppError && error.code !== 'NOT_FOUND') {
        await this.recordAudit(this.prisma, actor, id, 'media.purge_rejected', {
          reason: { from: null, to: error.code },
        })
      }
      throw error
    }

    const failed: string[] = []
    for (const key of keys) {
      try {
        await this.storage.remove(key)
      } catch (error) {
        failed.push(key)
        this.logger.error(`永久刪除後移除檔案失敗：${key}`, error instanceof Error ? error.stack : String(error))
      }
    }
    if (failed.length > 0) {
      // 資料已刪除，殘留檔案不會被任何網址讀到；記錄 key 供人工清理
      await this.recordAudit(this.prisma, actor, id, 'media.purge_files_failed', { storageKeys: { from: failed, to: null } })
    }
  }

  private async assertExists(id: string): Promise<void> {
    const found = await this.prisma.mediaAsset.findUnique({ where: { id }, select: { id: true } })
    if (found === null) throw new AppError('NOT_FOUND', '找不到此媒體')
  }

  private async lockAndLoad(tx: TransactionClient, id: string) {
    if (!(await lockRowForUpdate(tx, 'media_assets', id))) throw new AppError('NOT_FOUND', '找不到此媒體')
    return tx.mediaAsset.findUniqueOrThrow({ where: { id } })
  }

  // 必須在 media_assets FOR UPDATE 之後呼叫；DRAFT 或 REVISION 任一引用都算使用中
  private async assertNotReferenced(tx: TransactionClient, id: string): Promise<void> {
    const refs = await tx.contentMediaRef.count({ where: { mediaId: id } })
    if (refs > 0) {
      throw new AppError('MEDIA_IN_USE', `此媒體仍被 ${refs} 處內容草稿或版本引用，無法移除`)
    }
  }

  private recordAudit(
    client: TransactionClient,
    actor: ActorContext,
    id: string,
    action: string,
    changes: Record<string, FieldChange>,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.user.id, resourceType: MEDIA_AUDIT_RESOURCE, resourceId: id, action, changes, requestId: actor.requestId },
      client,
    )
  }
}

// 去除前後空白、空值與重複，保留輸入順序
export function normalizeTags(tags: readonly string[]): string[] {
  const result: string[] = []
  for (const raw of tags) {
    const tag = raw.trim()
    if (tag !== '' && !result.includes(tag)) result.push(tag)
  }
  return result
}

function buildListWhere(query: ListMediaQueryDto): Prisma.MediaAssetWhereInput {
  const conditions: Prisma.MediaAssetWhereInput[] = [{ trashedAt: query.trashed === 'true' ? { not: null } : null }]
  if (query.q !== undefined && query.q !== '') {
    conditions.push({
      OR: [
        { title: { contains: query.q, mode: 'insensitive' } },
        { originalFilename: { contains: query.q, mode: 'insensitive' } },
      ],
    })
  }
  if (query.category === UNCATEGORIZED) conditions.push({ OR: [{ category: UNCATEGORIZED }, { category: null }] })
  else if (query.category !== undefined && query.category !== '') conditions.push({ category: query.category })
  if (query.tag !== undefined && query.tag !== '') conditions.push({ tags: { has: query.tag } })
  if (query.status !== undefined) conditions.push({ status: query.status })
  if (query.usage === 'IN_USE') conditions.push({ usages: { some: {} } })
  if (query.usage === 'UNUSED') conditions.push({ usages: { none: {} } })
  return { AND: conditions }
}
