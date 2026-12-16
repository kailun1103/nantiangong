import { randomBytes } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { AppError, type FieldErrors } from '../../common/errors/app-error'
import { isUniqueViolation } from '../../database/database-errors'
import { lockRowForUpdate, lockRowsForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransactionWithRetry, type TransactionClient } from '../../database/transactions'
import { Prisma } from '../../generated/prisma/client'
import type { ContentKind } from '../../generated/prisma/enums'
import { AuditService } from '../audit/audit.service'
import { MediaHeroService } from '../media/hero/media-hero.service'
import { ContentAdminService } from './content-admin.service'
import { ContentDetailedError, ContentVersionConflict } from './content-errors'
import { CONTENT_AUDIT_RESOURCE, isCollectionKind, isSingletonKind, KIND_LABELS } from './content-kinds'
import { CONTENT_LIMITS } from './content-limits'
import { type LockedMedia, lockMediaForShare } from './content-media'
import { draftOf, ENTRY_INCLUDE, type EntryRow, toJsonInput } from './content-mapper'
import { fieldErrorsToIssues, issuesToFieldErrors, requiredFieldIssues } from './content-publish-check'
import { collectEntryRefs, collectMediaRefs } from './content-refs'
import { copyRevisionRefs, createRevision, nextRevisionNo, replaceDraftRefs } from './content-store'
import type {
  ArchiveContentDto,
  ContentEntryDetailDto,
  ContentPublishCheckDto,
  ContentPublishIssueDto,
  ContentPublishResultDto,
  CreateContentDto,
  DeleteContentQueryDto,
  ExpectedVersionDto,
  PublishOrderDto,
  PublishOrderResultDto,
  RestoreRevisionDto,
  SaveDraftDto,
  UnpublishContentDto,
} from './dto/admin.dto'
import type { ContentPayload } from './dto/payloads.dto'
import {
  changedTopLevelFields,
  defaultPayload,
  isRecord,
  type JsonRecord,
  jsonEquals,
  payloadSortOrder,
  payloadTitle,
  readPayload,
  toPlainJson,
  validatePayload,
} from './validation/payload-validation'

const SLUG_PREFIX: Readonly<Record<ContentKind, string>> = {
  HOME: 'home',
  TEMPLE: 'temple',
  SITE_SETTINGS: 'site-settings',
  SERVICE: 'service',
  EVENT: 'event',
  DEITY: 'deity',
  PRIEST: 'priest',
}

type DraftRefMode = 'save' | 'restore'

interface PublishEvaluation {
  issues: ContentPublishIssueDto[]
  // 已固化（替代文字帶入媒體預設值）的 payload；有 issues 時為 undefined
  resolved: ContentPayload | undefined
}

// 內容的變更流程。鎖定順序：content_entries（依 id）→ booking_services → … → media_assets（FOR SHARE）
@Injectable()
export class ContentWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly admin: ContentAdminService,
    private readonly hero: MediaHeroService,
  ) {}

  // ---------- 新增／複製 ----------

  async create(kind: ContentKind, dto: CreateContentDto, user: AuthenticatedUser, requestId: string): Promise<ContentEntryDetailDto> {
    if (isSingletonKind(kind)) throw new AppError('INVALID_TRANSITION', `${KIND_LABELS[kind]}是固定的單筆內容，不可新增`)
    if (dto.payload !== undefined && dto.payload.kind !== undefined && dto.payload.kind !== kind) {
      throw AppError.validation({ payload: { kind: [`內容種類必須是 ${kind}`] } })
    }
    const merged: JsonRecord = { ...defaultPayload(kind), ...(dto.payload ?? {}), kind }
    const payload = this.validateOrThrow(kind, merged)
    return this.createEntry(kind, payload, dto.slug, user, requestId, 'content.created', {})
  }

  async duplicate(kind: ContentKind, idParam: string, user: AuthenticatedUser, requestId: string): Promise<ContentEntryDetailDto> {
    if (isSingletonKind(kind)) throw new AppError('INVALID_TRANSITION', `${KIND_LABELS[kind]}是固定的單筆內容，不可複製`)
    const source = await this.admin.findEntry(this.prisma, kind, idParam)
    const plain = toPlainJson(draftOf(source))
    if (!isRecord(plain)) throw new AppError('INTERNAL_ERROR')
    const copy = withCopyTitle(plain)
    const payload = this.validateOrThrow(kind, copy)
    const baseSlug = source.slug === null ? undefined : `${source.slug}-copy`.slice(0, CONTENT_LIMITS.slug).replace(/-+$/, '')
    return this.createEntry(kind, payload, baseSlug, user, requestId, 'content.duplicated', { sourceId: source.id }, true)
  }

  private async createEntry(
    kind: ContentKind,
    payload: ContentPayload,
    requestedSlug: string | undefined,
    user: AuthenticatedUser,
    requestId: string,
    action: string,
    extraChanges: Record<string, unknown>,
    uniquifySlug = false,
  ): Promise<ContentEntryDetailDto> {
    const entryId = await runInTransactionWithRetry(
      this.prisma,
      async (tx) => {
        const slug = await this.pickSlug(tx, kind, requestedSlug, uniquifySlug)
        let created: { id: string }
        try {
          created = await tx.contentEntry.create({
            data: { kind, slug, draftPayload: toJsonInput(payload) },
            select: { id: true },
          })
        } catch (error) {
          if (isUniqueViolation(error)) throw AppError.validation({ slug: ['此網址代稱已被使用'] })
          throw error
        }
        await this.syncDraftRefs(tx, created.id, payload, 'save')
        let bookingCode: string | undefined
        if (kind === 'SERVICE') {
          bookingCode = await this.pickBookingCode(tx, slug)
          await tx.bookingService.create({
            data: { code: bookingCode, contentEntryId: created.id, bookingEnabled: false, specialDateOnly: false },
          })
        }
        await this.audit.record(
          {
            actorId: user.id,
            resourceType: CONTENT_AUDIT_RESOURCE,
            resourceId: created.id,
            action,
            changes: { kind, slug, title: payloadTitle(payload), ...(bookingCode === undefined ? {} : { bookingCode }), ...extraChanges },
            requestId,
          },
          tx,
        )
        return created.id
      },
      { retry: { maxAttempts: 3 } },
    )
    return this.admin.detailById(this.prisma, entryId)
  }

  // ---------- 草稿 ----------

  async saveDraft(
    kind: ContentKind,
    idParam: string,
    dto: SaveDraftDto,
    user: AuthenticatedUser,
    requestId: string,
  ): Promise<ContentEntryDetailDto> {
    const payload = this.validateOrThrow(kind, dto.payload)
    const checkpoint = dto.checkpoint === true
    const entryId = await this.withConflict(() =>
      runInTransactionWithRetry(
        this.prisma,
        async (tx) => {
          const entry = await this.lockEntry(tx, kind, idParam)
          this.assertNotArchived(entry)
          this.assertVersion(entry, dto.expectedVersion)
          const slug = await this.nextSlug(tx, entry, dto.slug)
          const previous = entry.draftPayload
          const unchanged = slug === entry.slug && jsonEquals(previous, toPlainJson(payload))
          // 內容沒有變動的 autosave 不遞增版本、不清除送審、不寫紀錄
          if (unchanged && !checkpoint) return entry.id
          let nextVersion = entry.draftVersion
          if (!unchanged) {
            await this.syncDraftRefs(tx, entry.id, payload, 'save')
            nextVersion = entry.draftVersion + 1
            await tx.contentEntry.update({
              where: { id: entry.id },
              data: { draftPayload: toJsonInput(payload), draftVersion: nextVersion, slug, ...CLEAR_REVIEW },
            })
          }
          let checkpointNo: number | undefined
          if (checkpoint) checkpointNo = await this.checkpointIfChanged(tx, entry.id, payload, 'CHECKPOINT', user.id)
          if (unchanged && checkpointNo === undefined) return entry.id
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: checkpoint ? 'content.checkpoint_saved' : 'content.draft_saved',
              changes: {
                draftVersion: { from: entry.draftVersion, to: nextVersion },
                fields: changedTopLevelFields(previous, toPlainJson(payload)),
                ...(slug === entry.slug ? {} : { slug: { from: entry.slug, to: slug } }),
                ...(checkpointNo === undefined ? {} : { revisionNo: checkpointNo }),
              },
              requestId,
            },
            tx,
          )
          return entry.id
        },
        { retry: { maxAttempts: 3 } },
      ),
    )
    return this.admin.detailById(this.prisma, entryId)
  }

  // ---------- 送審 ----------

  async submit(
    kind: ContentKind,
    idParam: string,
    dto: ExpectedVersionDto,
    user: AuthenticatedUser,
    requestId: string,
  ): Promise<ContentEntryDetailDto> {
    const entryId = await this.withConflict(() =>
      runInTransactionWithRetry(
        this.prisma,
        async (tx) => {
          const entry = await this.lockEntry(tx, kind, idParam)
          this.assertNotArchived(entry)
          this.assertVersion(entry, dto.expectedVersion)
          const revisionNo = await this.checkpointIfChanged(tx, entry.id, draftOf(entry), 'SUBMIT', user.id)
          await tx.contentEntry.update({
            where: { id: entry.id },
            data: { reviewRequestedVersion: entry.draftVersion, reviewRequestedById: user.id, reviewRequestedAt: new Date() },
          })
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: 'content.submitted',
              changes: { draftVersion: entry.draftVersion, ...(revisionNo === undefined ? {} : { revisionNo }) },
              requestId,
            },
            tx,
          )
          return entry.id
        },
        { retry: { maxAttempts: 3 } },
      ),
    )
    return this.admin.detailById(this.prisma, entryId)
  }

  // ---------- 發布 ----------

  async publishCheck(kind: ContentKind, idParam: string): Promise<ContentPublishCheckDto> {
    const entry = await this.admin.findEntry(this.prisma, kind, idParam)
    // 唯讀交易：與發布相同的檢查，但不鎖內容列
    const evaluation = await runInTransactionWithRetry(this.prisma, (tx) => this.evaluatePublish(tx, entry), { retry: { maxAttempts: 3 } })
    const unchanged =
      evaluation.resolved !== undefined &&
      entry.publishedRevision !== null &&
      jsonEquals(toPlainJson(evaluation.resolved), entry.publishedRevision.payload)
    if (entry.archivedAt !== null) {
      evaluation.issues.unshift({ path: '', category: 'INVALID', message: '已封存的內容需先解除封存' })
    }
    return { ok: evaluation.issues.length === 0, unchanged, issues: evaluation.issues }
  }

  async publish(
    kind: ContentKind,
    idParam: string,
    dto: ExpectedVersionDto,
    user: AuthenticatedUser,
    requestId: string,
  ): Promise<ContentPublishResultDto> {
    const outcome = await this.withConflict(() =>
      runInTransactionWithRetry(
        this.prisma,
        async (tx) => {
          const id = await this.admin.resolveId(tx, kind, idParam)
          // 先讀出草稿引用的對象，與本身一起依 id 排序鎖定，避免與下架被引用內容交錯
          const peek = await tx.contentEntry.findUnique({ where: { id }, select: { kind: true, draftPayload: true } })
          if (peek === null || peek.kind !== kind) throw new AppError('NOT_FOUND', '找不到此內容')
          const peekPayload = readPayload(kind, peek.draftPayload)
          const peekTargets = peekPayload === undefined ? [] : collectEntryRefs(peekPayload).map((ref) => ref.targetEntryId)
          const locked = new Set(await lockRowsForUpdate(tx, 'content_entries', [id, ...peekTargets]))
          const entry = await this.loadEntry(tx, kind, id)
          this.assertNotArchived(entry)
          this.assertVersion(entry, dto.expectedVersion)
          const current = readPayload(kind, entry.draftPayload)
          if (current !== undefined) {
            const extra = collectEntryRefs(current)
              .map((ref) => ref.targetEntryId)
              .filter((target) => !locked.has(target))
            if (extra.length > 0) await lockRowsForUpdate(tx, 'content_entries', extra)
          }

          const evaluation = await this.evaluatePublish(tx, entry)
          if (evaluation.resolved === undefined || evaluation.issues.length > 0) {
            throw new ContentDetailedError('PUBLISH_BLOCKED', {
              message: '發布前檢查未通過，請先處理列出的項目',
              fieldErrors: { payload: issuesToFieldErrors(evaluation.issues) },
              details: { issues: evaluation.issues },
            })
          }
          const resolved = evaluation.resolved
          if (entry.publishedRevision !== null && jsonEquals(toPlainJson(resolved), entry.publishedRevision.payload)) {
            return { entryId: entry.id, status: 'UNCHANGED' as const, revisionNo: entry.publishedRevision.revisionNo }
          }

          const revision = await createRevision(tx, { entryId: entry.id, payload: resolved, source: 'PUBLISH', createdById: user.id })
          const nextVersion = entry.draftVersion + 1
          const now = new Date()
          await tx.contentEntry.update({
            where: { id: entry.id },
            data: {
              publishedRevisionId: revision.id,
              draftPayload: toJsonInput(resolved),
              draftVersion: nextVersion,
              firstPublishedAt: entry.firstPublishedAt ?? now,
              ...CLEAR_REVIEW,
            },
          })
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: 'content.published',
              changes: {
                revisionNo: { from: entry.publishedRevision?.revisionNo ?? null, to: revision.revisionNo },
                draftVersion: { from: entry.draftVersion, to: nextVersion },
              },
              requestId,
            },
            tx,
          )
          return { entryId: entry.id, status: 'PUBLISHED' as const, revisionNo: revision.revisionNo }
        },
        { retry: { maxAttempts: 3 } },
      ),
    )
    // 首頁主視覺高解析版在背景產生（不等待、失敗不影響發布）；內容沒變時也排一次，補做先前失敗的部分
    if (kind === 'HOME') this.hero.scheduleHomeHeroSync('發布首頁')
    const entry = await this.admin.detailById(this.prisma, outcome.entryId)
    return {
      status: outcome.status,
      message: outcome.status === 'UNCHANGED' ? '已是目前版本' : '已發布',
      revisionNo: outcome.revisionNo,
      entry,
    }
  }

  // 發布前檢查：payload 格式與連結、必填、引用對象已發布、媒體 READY 且未回收
  private async evaluatePublish(tx: TransactionClient, entry: EntryRow): Promise<PublishEvaluation> {
    const validation = validatePayload(entry.kind, entry.draftPayload)
    if (!validation.ok) return { issues: fieldErrorsToIssues(validation.fieldErrors), resolved: undefined }
    const payload = validation.payload
    const issues = requiredFieldIssues(payload, entry.slug, isCollectionKind(entry.kind))

    const refs = collectEntryRefs(payload)
    if (refs.length > 0) {
      const targets = await tx.contentEntry.findMany({
        where: { id: { in: refs.map((ref) => ref.targetEntryId) } },
        select: { id: true, kind: true, archivedAt: true, publishedRevision: { select: { payload: true } } },
      })
      const byId = new Map(targets.map((target) => [target.id, target]))
      for (const ref of refs) {
        const target = byId.get(ref.targetEntryId)
        const label = KIND_LABELS[ref.targetKind]
        if (target === undefined || target.kind !== ref.targetKind) {
          issues.push({ path: ref.fieldPath, category: 'REFERENCE', message: `引用的${label}不存在` })
        } else if (target.archivedAt !== null) {
          issues.push({ path: ref.fieldPath, category: 'REFERENCE', message: `引用的${label}已封存` })
        } else if (target.publishedRevision === null) {
          issues.push({ path: ref.fieldPath, category: 'REFERENCE', message: `引用的${label}尚未發布` })
        } else if (ref.fieldPath === 'mainDeityId') {
          const deity = readPayload('DEITY', target.publishedRevision.payload)
          if (deity?.kind !== 'DEITY' || deity.category !== 'MAIN') {
            issues.push({ path: ref.fieldPath, category: 'REFERENCE', message: '主祀必須是已發布、分類為主祀的神明' })
          }
        }
      }
    }

    const mediaRefs = collectMediaRefs(payload)
    const media = await lockMediaForShare(
      tx,
      mediaRefs.map((ref) => ref.mediaId),
    )
    for (const ref of mediaRefs) {
      const item = media.get(ref.mediaId)
      if (item === undefined) issues.push({ path: ref.fieldPath, category: 'MEDIA', message: '找不到此圖片，請重新選擇' })
      else if (item.trashed) issues.push({ path: ref.fieldPath, category: 'MEDIA', message: '圖片已移到回收區，請重新選擇' })
      else if (item.status === 'FAILED') issues.push({ path: ref.fieldPath, category: 'MEDIA', message: '圖片處理失敗，請重試處理或重新選擇' })
      else if (item.status !== 'READY') issues.push({ path: ref.fieldPath, category: 'MEDIA', message: '圖片尚未處理完成' })
    }
    if (issues.length > 0) return { issues, resolved: undefined }
    return { issues, resolved: resolveImages(entry.kind, payload, media) }
  }

  // ---------- 下架／封存／解除封存 ----------

  async unpublish(
    kind: ContentKind,
    idParam: string,
    dto: UnpublishContentDto,
    user: AuthenticatedUser,
    requestId: string,
  ): Promise<ContentEntryDetailDto> {
    if (isSingletonKind(kind)) throw new AppError('INVALID_TRANSITION', `${KIND_LABELS[kind]}是網站共同資料，不可整筆下架；請發布新版或調整區塊顯示`)
    const entryId = await this.withConflict(() =>
      runInTransactionWithRetry(
        this.prisma,
        async (tx) => {
          const entry = await this.lockEntry(tx, kind, idParam)
          this.assertVersion(entry, dto.expectedVersion)
          if (entry.publishedRevision === null) throw new AppError('INVALID_TRANSITION', '目前沒有公開版本')
          await this.assertNotReferenced(tx, entry)
          const appointments = await this.confirmServiceImpact(tx, entry, dto.confirmedActiveAppointments)
          const nextVersion = entry.draftVersion + 1
          await tx.contentEntry.update({ where: { id: entry.id }, data: { publishedRevisionId: null, draftVersion: nextVersion, ...carryReview(entry, nextVersion) } })
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: 'content.unpublished',
              changes: {
                publishedRevisionNo: { from: entry.publishedRevision.revisionNo, to: null },
                draftVersion: { from: entry.draftVersion, to: nextVersion },
                reason: dto.reason,
                ...(appointments === null ? {} : { futureActiveAppointments: appointments }),
              },
              requestId,
            },
            tx,
          )
          return entry.id
        },
        { retry: { maxAttempts: 3 } },
      ),
    )
    return this.admin.detailById(this.prisma, entryId)
  }

  async archive(
    kind: ContentKind,
    idParam: string,
    dto: ArchiveContentDto,
    user: AuthenticatedUser,
    requestId: string,
  ): Promise<ContentEntryDetailDto> {
    if (isSingletonKind(kind)) throw new AppError('INVALID_TRANSITION', `${KIND_LABELS[kind]}是網站共同資料，不可封存`)
    const entryId = await this.withConflict(() =>
      runInTransactionWithRetry(
        this.prisma,
        async (tx) => {
          const entry = await this.lockEntry(tx, kind, idParam)
          this.assertVersion(entry, dto.expectedVersion)
          if (entry.archivedAt !== null) throw new AppError('INVALID_TRANSITION', '此內容已封存')
          if (entry.publishedRevision !== null) await this.assertNotReferenced(tx, entry)
          const appointments = await this.confirmServiceImpact(tx, entry, dto.confirmedActiveAppointments)
          const nextVersion = entry.draftVersion + 1
          await tx.contentEntry.update({
            where: { id: entry.id },
            data: { archivedAt: new Date(), publishedRevisionId: null, draftVersion: nextVersion, ...carryReview(entry, nextVersion) },
          })
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: 'content.archived',
              changes: {
                archived: { from: false, to: true },
                publishedRevisionNo: { from: entry.publishedRevision?.revisionNo ?? null, to: null },
                draftVersion: { from: entry.draftVersion, to: nextVersion },
                ...(dto.reason === undefined ? {} : { reason: dto.reason }),
                ...(appointments === null ? {} : { futureActiveAppointments: appointments }),
              },
              requestId,
            },
            tx,
          )
          return entry.id
        },
        { retry: { maxAttempts: 3 } },
      ),
    )
    return this.admin.detailById(this.prisma, entryId)
  }

  async unarchive(
    kind: ContentKind,
    idParam: string,
    dto: ExpectedVersionDto,
    user: AuthenticatedUser,
    requestId: string,
  ): Promise<ContentEntryDetailDto> {
    const entryId = await this.withConflict(() =>
      runInTransactionWithRetry(
        this.prisma,
        async (tx) => {
          const entry = await this.lockEntry(tx, kind, idParam)
          this.assertVersion(entry, dto.expectedVersion)
          if (entry.archivedAt === null) throw new AppError('INVALID_TRANSITION', '此內容沒有封存')
          const nextVersion = entry.draftVersion + 1
          await tx.contentEntry.update({ where: { id: entry.id }, data: { archivedAt: null, draftVersion: nextVersion, ...carryReview(entry, nextVersion) } })
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: 'content.unarchived',
              changes: { archived: { from: true, to: false }, draftVersion: { from: entry.draftVersion, to: nextVersion } },
              requestId,
            },
            tx,
          )
          return entry.id
        },
        { retry: { maxAttempts: 3 } },
      ),
    )
    return this.admin.detailById(this.prisma, entryId)
  }

  // ---------- 永久刪除（限從未發布） ----------

  // 連同草稿與版本的引用、所有版本一併刪除；SERVICE 一併刪除尚無時段與預約紀錄的預約服務。
  // 其他內容「舊版本」對此項的引用紀錄一併移除（快照本身不改；日後還原該版本時由草稿引用檢查要求重新選擇）
  async remove(kind: ContentKind, idParam: string, dto: DeleteContentQueryDto, user: AuthenticatedUser, requestId: string): Promise<void> {
    if (isSingletonKind(kind)) throw new AppError('INVALID_TRANSITION', `${KIND_LABELS[kind]}是固定的單筆內容，不可刪除`)
    await this.withConflict(() =>
      runInTransactionWithRetry(
        this.prisma,
        async (tx) => {
          const entry = await this.lockEntry(tx, kind, idParam)
          this.assertVersion(entry, dto.expectedVersion)
          if (entry.firstPublishedAt !== null || entry.publishedRevisionId !== null) {
            throw new AppError('INVALID_TRANSITION', '已發布過的內容不能刪除，請改用下架或封存')
          }
          // 鎖住此列後，其他內容無法再新增對它的引用（外鍵需要 KEY SHARE），以下檢查在提交前都成立
          await this.assertNotReferencedForDelete(tx, entry)
          const bookingService = entry.bookingService
          if (bookingService !== null) {
            await lockRowForUpdate(tx, 'booking_services', bookingService.id)
            const slots = await tx.slotService.count({ where: { serviceId: bookingService.id } })
            const appointments = await tx.appointment.count({ where: { serviceId: bookingService.id } })
            const logs = await tx.appointmentLog.count({
              where: { OR: [{ fromServiceId: bookingService.id }, { toServiceId: bookingService.id }] },
            })
            if (slots + appointments + logs > 0) {
              throw new AppError('INVALID_TRANSITION', '此服務已設定預約時段或有預約紀錄，不能刪除，請改用封存')
            }
          }

          // 外鍵順序：引用（他人舊版本 → 本身草稿與版本）→ 版本 → 預約服務 → 內容本身
          await tx.contentEntryRef.deleteMany({ where: { targetEntryId: entry.id, entryId: { not: entry.id }, scope: 'REVISION' } })
          await tx.contentMediaRef.deleteMany({ where: { entryId: entry.id } })
          await tx.contentEntryRef.deleteMany({ where: { entryId: entry.id } })
          const revisions = await tx.contentRevision.deleteMany({ where: { entryId: entry.id } })
          if (bookingService !== null) await tx.bookingService.delete({ where: { id: bookingService.id } })
          await tx.contentEntry.delete({ where: { id: entry.id } })
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: 'content.deleted',
              changes: {
                kind: entry.kind,
                slug: entry.slug,
                title: payloadTitle(draftOf(entry)),
                revisionCount: revisions.count,
                ...(bookingService === null ? {} : { bookingCode: bookingService.code }),
              },
              requestId,
            },
            tx,
          )
        },
        { retry: { maxAttempts: 3 } },
      ),
    )
  }

  // ---------- 還原 ----------

  async restore(
    kind: ContentKind,
    idParam: string,
    dto: RestoreRevisionDto,
    user: AuthenticatedUser,
    requestId: string,
  ): Promise<ContentEntryDetailDto> {
    const entryId = await this.withConflict(() =>
      runInTransactionWithRetry(
        this.prisma,
        async (tx) => {
          const entry = await this.lockEntry(tx, kind, idParam)
          this.assertNotArchived(entry)
          this.assertVersion(entry, dto.expectedVersion)
          const revision = await tx.contentRevision.findFirst({
            where: { id: dto.revisionId.toLowerCase(), entryId: entry.id },
            select: { id: true, revisionNo: true, payload: true },
          })
          if (revision === null) throw new AppError('NOT_FOUND', '找不到此版本')
          const validation = validatePayload(kind, revision.payload)
          if (!validation.ok) {
            throw AppError.validation({ revisionId: ['此版本不符合目前的內容格式，無法還原'] })
          }
          await this.syncDraftRefs(tx, entry.id, validation.payload, 'restore')
          const nextVersion = entry.draftVersion + 1
          await tx.contentEntry.update({
            where: { id: entry.id },
            data: { draftPayload: toJsonInput(validation.payload), draftVersion: nextVersion, ...CLEAR_REVIEW },
          })
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: 'content.revision_restored',
              changes: {
                revisionNo: revision.revisionNo,
                draftVersion: { from: entry.draftVersion, to: nextVersion },
                fields: changedTopLevelFields(entry.draftPayload, revision.payload),
              },
              requestId,
            },
            tx,
          )
          return entry.id
        },
        { retry: { maxAttempts: 3 } },
      ),
    )
    return this.admin.detailById(this.prisma, entryId)
  }

  // ---------- 發布排序 ----------

  async publishOrder(kind: ContentKind, dto: PublishOrderDto, user: AuthenticatedUser, requestId: string): Promise<PublishOrderResultDto> {
    if (!isCollectionKind(kind)) throw new AppError('INVALID_TRANSITION', `${KIND_LABELS[kind]}沒有排序`)
    const ids = dto.items.map((item) => item.id.toLowerCase())
    if (new Set(ids).size !== ids.length) throw AppError.validation({ items: ['項目不可重複'] })
    const result = await runInTransactionWithRetry(
      this.prisma,
      async (tx) => {
        const locked = await lockRowsForUpdate(tx, 'content_entries', ids)
        if (locked.length !== ids.length) throw new AppError('NOT_FOUND', '部分內容不存在')
        const entries = await tx.contentEntry.findMany({ where: { id: { in: ids } }, include: ENTRY_INCLUDE })
        const byId = new Map(entries.map((entry) => [entry.id, entry]))
        const versionErrors: FieldErrors = {}
        dto.items.forEach((item, index) => {
          const entry = byId.get(item.id.toLowerCase())
          if (entry === undefined || entry.kind !== kind) throw new AppError('NOT_FOUND', '部分內容不存在或種類不符')
          if (entry.archivedAt !== null) throw new AppError('INVALID_TRANSITION', `「${payloadTitle(draftOf(entry))}」已封存，不能排序`)
          if (entry.draftVersion !== item.expectedVersion) versionErrors[String(index)] = ['此項已被其他人更新，請重新載入']
        })
        if (Object.keys(versionErrors).length > 0) {
          throw new AppError('EDIT_CONFLICT', { fieldErrors: { items: versionErrors } })
        }

        let publishedCount = 0
        let draftOnlyCount = 0
        for (const [index, item] of dto.items.entries()) {
          const entry = byId.get(item.id.toLowerCase())
          if (entry === undefined) continue
          const sortOrder = (index + 1) * 10
          const draftPlain = toPlainJson(entry.draftPayload)
          if (!isRecord(draftPlain)) throw new AppError('INTERNAL_ERROR')
          const previousDraftOrder = payloadSortOrder(readPayload(kind, draftPlain))
          const nextDraft = readPayload(kind, { ...draftPlain, sortOrder })
          if (nextDraft === undefined) throw new AppError('INTERNAL_ERROR')

          let newRevisionNo: number | undefined
          const published = entry.publishedRevision
          const publishedPayload = published === null ? undefined : readPayload(kind, published.payload)
          if (published !== null && publishedPayload !== undefined && payloadSortOrder(publishedPayload) !== sortOrder) {
            const publishedPlain = toPlainJson(published.payload)
            const reordered = isRecord(publishedPlain) ? readPayload(kind, { ...publishedPlain, sortOrder }) : undefined
            if (reordered === undefined) throw new AppError('INTERNAL_ERROR')
            const revision = await tx.contentRevision.create({
              data: {
                entryId: entry.id,
                revisionNo: await nextRevisionNo(tx, entry.id),
                payload: toJsonInput(reordered),
                source: 'ORDER',
                createdById: user.id,
              },
              select: { id: true, revisionNo: true },
            })
            await copyRevisionRefs(tx, entry.id, published.id, revision.id)
            await tx.contentEntry.update({ where: { id: entry.id }, data: { publishedRevisionId: revision.id } })
            newRevisionNo = revision.revisionNo
            publishedCount += 1
          } else if (published === null) {
            draftOnlyCount += 1
          }

          const nextVersion = entry.draftVersion + 1
          await tx.contentEntry.update({
            where: { id: entry.id },
            data: {
              draftPayload: toJsonInput(nextDraft),
              draftVersion: nextVersion,
              // 只改了順序：原本有效的送審跟著新版本，不因排序清除
              ...carryReview(entry, nextVersion),
            },
          })
          await this.audit.record(
            {
              actorId: user.id,
              resourceType: CONTENT_AUDIT_RESOURCE,
              resourceId: entry.id,
              action: 'content.reordered',
              changes: {
                sortOrder: { from: previousDraftOrder, to: sortOrder },
                draftVersion: { from: entry.draftVersion, to: nextVersion },
                ...(newRevisionNo === undefined ? {} : { revisionNo: newRevisionNo }),
              },
              requestId,
            },
            tx,
          )
        }
        return { publishedCount, draftOnlyCount }
      },
      { retry: { maxAttempts: 3 } },
    )
    return { ...result, items: await this.admin.listItemsByIds(this.prisma, ids) }
  }

  // ---------- 內部工具 ----------

  private validateOrThrow(kind: ContentKind, value: unknown): ContentPayload {
    const result = validatePayload(kind, value)
    if (!result.ok) throw AppError.validation({ payload: result.fieldErrors })
    return result.payload
  }

  private async lockEntry(tx: TransactionClient, kind: ContentKind, idParam: string): Promise<EntryRow> {
    const id = await this.admin.resolveId(tx, kind, idParam)
    if (!(await lockRowForUpdate(tx, 'content_entries', id))) throw new AppError('NOT_FOUND', '找不到此內容')
    return this.loadEntry(tx, kind, id)
  }

  private async loadEntry(tx: TransactionClient, kind: ContentKind, id: string): Promise<EntryRow> {
    const entry = await tx.contentEntry.findUnique({ where: { id }, include: ENTRY_INCLUDE })
    if (entry === null || entry.kind !== kind) throw new AppError('NOT_FOUND', '找不到此內容')
    return entry
  }

  private assertVersion(entry: EntryRow, expectedVersion: number): void {
    if (entry.draftVersion !== expectedVersion) throw new ContentVersionConflict(entry.id)
  }

  private assertNotArchived(entry: EntryRow): void {
    if (entry.archivedAt !== null) throw new AppError('INVALID_TRANSITION', '已封存的內容需先解除封存')
  }

  // 版本衝突：交易結束後讀出伺服器最新狀態一併回傳，讓畫面保留本機輸入並比對
  private async withConflict<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      if (!(error instanceof ContentVersionConflict)) throw error
      const current = await this.admin.detailById(this.prisma, error.entryId)
      throw new ContentDetailedError('EDIT_CONFLICT', { details: { current } })
    }
  }

  // slug：只在從未發布前可改；kind 內唯一
  private async nextSlug(tx: TransactionClient, entry: EntryRow, requested: string | undefined): Promise<string | null> {
    if (requested === undefined || requested === entry.slug) return entry.slug
    if (isSingletonKind(entry.kind)) throw AppError.validation({ slug: ['此內容沒有網址代稱'] })
    if (entry.firstPublishedAt !== null) throw AppError.validation({ slug: ['已發布過的內容不可修改網址代稱'] })
    const taken = await tx.contentEntry.findFirst({ where: { kind: entry.kind, slug: requested, NOT: { id: entry.id } }, select: { id: true } })
    if (taken !== null) throw AppError.validation({ slug: ['此網址代稱已被使用'] })
    return requested
  }

  private async pickSlug(tx: TransactionClient, kind: ContentKind, requested: string | undefined, uniquify: boolean): Promise<string> {
    if (requested !== undefined && !uniquify) {
      const taken = await tx.contentEntry.findFirst({ where: { kind, slug: requested }, select: { id: true } })
      if (taken !== null) throw AppError.validation({ slug: ['此網址代稱已被使用'] })
      return requested
    }
    const base = requested ?? `${SLUG_PREFIX[kind]}-${randomBytes(3).toString('hex')}`
    for (let attempt = 1; attempt <= 50; attempt += 1) {
      const suffix = attempt === 1 ? '' : `-${attempt}`
      const candidate = `${base.slice(0, CONTENT_LIMITS.slug - suffix.length).replace(/-+$/, '')}${suffix}`
      const taken = await tx.contentEntry.findFirst({ where: { kind, slug: candidate }, select: { id: true } })
      if (taken === null) return candidate
    }
    return `${SLUG_PREFIX[kind]}-${randomBytes(4).toString('hex')}`
  }

  // 預約服務代碼：建立後穩定；預設取 slug，重複時加序號
  private async pickBookingCode(tx: TransactionClient, slug: string): Promise<string> {
    for (let attempt = 1; attempt <= 50; attempt += 1) {
      const candidate = attempt === 1 ? slug : `${slug}-${attempt}`
      const taken = await tx.bookingService.findUnique({ where: { code: candidate }, select: { id: true } })
      if (taken === null) return candidate
    }
    return `service-${randomBytes(4).toString('hex')}`
  }

  // 草稿引用：鎖定媒體（FOR SHARE）檢查存在與回收狀態、檢查引用內容存在且種類正確，再重建 DRAFT refs。
  // 引用的內容先以 FOR KEY SHARE 鎖定（依鎖定順序排在媒體之前）：與永久刪除（FOR UPDATE）互斥，
  // 刪除提交後才輪到的儲存讀不到對象，回報「請選擇既有的…」而不是寫入引用時違反外鍵
  private async syncDraftRefs(tx: TransactionClient, entryId: string, payload: ContentPayload, mode: DraftRefMode): Promise<void> {
    const refs = collectEntryRefs(payload)
    const targetKinds = await lockRefTargets(
      tx,
      refs.map((ref) => ref.targetEntryId),
    )
    const mediaRefs = collectMediaRefs(payload)
    const media = await lockMediaForShare(
      tx,
      mediaRefs.map((ref) => ref.mediaId),
    )
    const mediaIssues: ContentPublishIssueDto[] = []
    let trashed = false
    for (const ref of mediaRefs) {
      const item = media.get(ref.mediaId)
      if (item === undefined) mediaIssues.push({ path: ref.fieldPath, category: 'MEDIA', message: '找不到此圖片，請重新選擇' })
      else if (item.trashed && mode === 'save') {
        trashed = true
        mediaIssues.push({ path: ref.fieldPath, category: 'MEDIA', message: '圖片已移到回收區，請重新選擇' })
      }
    }
    if (mediaIssues.length > 0) {
      const fieldErrors = { payload: issuesToFieldErrors(mediaIssues) }
      if (trashed) throw new AppError('MEDIA_NOT_READY', { fieldErrors })
      throw AppError.validation(fieldErrors)
    }

    const refIssues: ContentPublishIssueDto[] = refs
      .filter((ref) => ref.targetEntryId === entryId || targetKinds.get(ref.targetEntryId) !== ref.targetKind)
      .map((ref) => ({ path: ref.fieldPath, category: 'REFERENCE', message: `請選擇既有的${KIND_LABELS[ref.targetKind]}` }))
    if (refIssues.length > 0) throw AppError.validation({ payload: issuesToFieldErrors(refIssues) })
    await replaceDraftRefs(tx, entryId, payload)
  }

  // 與最近一個版本不同時才建立版本（避免無意義的重複快照）
  private async checkpointIfChanged(
    tx: TransactionClient,
    entryId: string,
    payload: ContentPayload,
    source: 'CHECKPOINT' | 'SUBMIT',
    userId: string,
  ): Promise<number | undefined> {
    const latest = await tx.contentRevision.findFirst({
      where: { entryId },
      orderBy: { revisionNo: 'desc' },
      select: { payload: true },
    })
    if (latest !== null && jsonEquals(latest.payload, toPlainJson(payload))) return undefined
    const revision = await createRevision(tx, { entryId, payload, source, createdById: userId })
    return revision.revisionNo
  }

  // 下架／封存前：目前公開內容仍引用此項時拒絕，並列出需要先更新的來源
  private async assertNotReferenced(tx: TransactionClient, entry: EntryRow): Promise<void> {
    const references = await this.admin.publicReferences(tx, entry.id)
    if (references.length === 0) return
    const fieldErrors: FieldErrors = { references: references.map((ref) => ref.label) }
    throw new ContentDetailedError('CONTENT_IN_USE', {
      message: `此內容仍被公開內容引用：${references.map((ref) => ref.label).join('、')}。請先更新引用來源再操作`,
      fieldErrors,
      details: { references },
    })
  }

  // 永久刪除前：其他內容的目前草稿或目前公開版本仍引用此項時拒絕（只在舊版本出現的引用不擋）
  private async assertNotReferencedForDelete(tx: TransactionClient, entry: EntryRow): Promise<void> {
    const references = await this.admin.blockingReferences(tx, entry.id)
    if (references.length === 0) return
    const labels = [...new Set(references.map((ref) => ref.label))]
    throw new ContentDetailedError('CONTENT_IN_USE', {
      message: `此內容仍被其他內容引用：${labels.join('、')}。請先移除引用再刪除`,
      fieldErrors: { references: labels },
      details: { references },
    })
  }

  // SERVICE：鎖 booking_services 後計算未來有效預約；未確認（確認數少於目前數量）時回 409
  private async confirmServiceImpact(tx: TransactionClient, entry: EntryRow, confirmed: number | undefined): Promise<number | null> {
    if (entry.kind !== 'SERVICE' || entry.bookingService === null) return null
    await lockRowForUpdate(tx, 'booking_services', entry.bookingService.id)
    const count = await this.admin.futureActiveAppointments(tx, entry.bookingService.id)
    if (count > (confirmed ?? 0)) {
      throw new ContentDetailedError('CONFLICT', {
        message: `此服務有 ${count} 筆未來的有效預約。操作後停止接受新申請，既有預約會保留供宮方處理；請確認後再執行`,
        fieldErrors: { confirmedActiveAppointments: [`請確認 ${count} 筆未來的有效預約`] },
        details: { futureActiveAppointments: count },
      })
    }
    return count
  }
}

// 送審標記：草稿內容被編輯（儲存、還原）或發布後清除（implementation-plan §8）；待審數以 review_requested_version IS NOT NULL 計算。
// 「需要重新送審」的提示由後台在存檔前後比對送審狀態處理
const CLEAR_REVIEW = { reviewRequestedVersion: null, reviewRequestedById: null, reviewRequestedAt: null } as const

// 不改草稿內容的操作（排序、下架、封存、解除封存）只遞增版本：有效的送審跟著新版本，維持待審
function carryReview(entry: EntryRow, nextVersion: number): { reviewRequestedVersion?: number } {
  return entry.reviewRequestedVersion !== null && entry.reviewRequestedVersion === entry.draftVersion
    ? { reviewRequestedVersion: nextVersion }
    : {}
}

// 依 id 排序對引用的內容加 FOR KEY SHARE 後讀出種類；不存在（含已被永久刪除）的 id 不在結果中。
// id 已由 payload 驗證確保為 UUID
async function lockRefTargets(tx: TransactionClient, ids: readonly string[]): Promise<Map<string, ContentKind>> {
  const sorted = [...new Set(ids.map((id) => id.toLowerCase()))].sort()
  if (sorted.length === 0) return new Map()
  const rows = await tx.$queryRaw<Array<{ id: string; kind: ContentKind }>>(
    Prisma.sql`SELECT "id"::text AS "id", "kind"::text AS "kind" FROM "content_entries"
      WHERE "id" = ANY(${sorted}::uuid[]) ORDER BY "id" FOR KEY SHARE`,
  )
  return new Map(rows.map((row) => [row.id, row.kind]))
}

// 複本：標題加「（複本）」，示範標記保留
function withCopyTitle(plain: JsonRecord): JsonRecord {
  const suffix = '（複本）'
  const key = typeof plain.title === 'string' ? 'title' : typeof plain.name === 'string' ? 'name' : undefined
  if (key === undefined) return plain
  const value = plain[key]
  if (typeof value !== 'string') return plain
  const limit = key === 'title' ? CONTENT_LIMITS.event.title : nameLimit(plain.kind)
  const base = value.slice(0, Math.max(0, limit - suffix.length))
  return { ...plain, [key]: `${base}${suffix}` }
}

function nameLimit(kind: unknown): number {
  switch (kind) {
    case 'SERVICE':
      return CONTENT_LIMITS.service.name
    case 'DEITY':
      return CONTENT_LIMITS.deity.name
    case 'PRIEST':
      return CONTENT_LIMITS.priest.name
    default:
      return CONTENT_LIMITS.temple.name
  }
}

// 發布時固化圖片：替代文字空白時帶入媒體的預設替代文字（含長文 mediaImage）
function resolveImages(kind: ContentKind, payload: ContentPayload, media: Map<string, LockedMedia>): ContentPayload {
  const plain = toPlainJson(payload)
  if (!isRecord(plain)) return payload
  for (const ref of collectMediaRefs(payload)) {
    const target = getAtPath(plain, ref.fieldPath)
    const defaultAlt = media.get(ref.mediaId)?.defaultAlt ?? ''
    if (!isRecord(target) || defaultAlt === '') continue
    const holder = isRecord(target.attrs) ? target.attrs : target
    if (typeof holder.alt === 'string' && holder.alt.trim() === '') holder.alt = defaultAlt
  }
  return readPayload(kind, plain) ?? payload
}

function getAtPath(root: unknown, path: string): unknown {
  let current: unknown = root
  for (const part of path.split('.')) {
    if (Array.isArray(current)) current = current[Number(part)]
    else if (isRecord(current)) current = current[part]
    else return undefined
  }
  return current
}
