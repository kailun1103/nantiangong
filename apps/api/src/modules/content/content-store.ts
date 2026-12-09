import type { ContentRevisionSource } from '../../generated/prisma/enums'
import type { TransactionClient } from '../../database/transactions'
import { toJsonInput } from './content-mapper'
import { collectEntryRefs, collectMediaRefs } from './content-refs'
import type { ContentPayload } from './dto/payloads.dto'

// 交易內的寫入工具（工作流程與 seed 共用）。呼叫前須已鎖定 content_entries 該列

export async function nextRevisionNo(tx: TransactionClient, entryId: string): Promise<number> {
  const result = await tx.contentRevision.aggregate({ where: { entryId }, _max: { revisionNo: true } })
  return (result._max.revisionNo ?? 0) + 1
}

// 建立不可變版本快照與其 REVISION 引用
export async function createRevision(
  tx: TransactionClient,
  input: { entryId: string; payload: ContentPayload; source: ContentRevisionSource; createdById: string | null },
): Promise<{ id: string; revisionNo: number }> {
  const revisionNo = await nextRevisionNo(tx, input.entryId)
  const revision = await tx.contentRevision.create({
    data: {
      entryId: input.entryId,
      revisionNo,
      payload: toJsonInput(input.payload),
      source: input.source,
      createdById: input.createdById,
    },
    select: { id: true, revisionNo: true },
  })
  await writeRevisionRefs(tx, input.entryId, revision.id, input.payload)
  return revision
}

export async function writeRevisionRefs(tx: TransactionClient, entryId: string, revisionId: string, payload: ContentPayload): Promise<void> {
  const mediaRefs = collectMediaRefs(payload)
  const entryRefs = collectEntryRefs(payload)
  if (mediaRefs.length > 0) {
    await tx.contentMediaRef.createMany({
      data: mediaRefs.map((ref) => ({ entryId, scope: 'REVISION' as const, revisionId, fieldPath: ref.fieldPath, mediaId: ref.mediaId })),
    })
  }
  if (entryRefs.length > 0) {
    await tx.contentEntryRef.createMany({
      data: entryRefs.map((ref) => ({
        entryId,
        scope: 'REVISION' as const,
        revisionId,
        fieldPath: ref.fieldPath,
        targetEntryId: ref.targetEntryId,
      })),
    })
  }
}

// 以目前草稿重建 DRAFT 引用（每次草稿儲存同步）
export async function replaceDraftRefs(tx: TransactionClient, entryId: string, payload: ContentPayload): Promise<void> {
  await tx.contentMediaRef.deleteMany({ where: { entryId, scope: 'DRAFT' } })
  await tx.contentEntryRef.deleteMany({ where: { entryId, scope: 'DRAFT' } })
  const mediaRefs = collectMediaRefs(payload)
  const entryRefs = collectEntryRefs(payload)
  if (mediaRefs.length > 0) {
    await tx.contentMediaRef.createMany({
      data: mediaRefs.map((ref) => ({ entryId, scope: 'DRAFT' as const, revisionId: null, fieldPath: ref.fieldPath, mediaId: ref.mediaId })),
    })
  }
  if (entryRefs.length > 0) {
    await tx.contentEntryRef.createMany({
      data: entryRefs.map((ref) => ({
        entryId,
        scope: 'DRAFT' as const,
        revisionId: null,
        fieldPath: ref.fieldPath,
        targetEntryId: ref.targetEntryId,
      })),
    })
  }
}

// 複製既有版本的 REVISION 引用到新版本（發布排序只改順序，引用不變）
export async function copyRevisionRefs(tx: TransactionClient, entryId: string, fromRevisionId: string, toRevisionId: string): Promise<void> {
  const [mediaRefs, entryRefs] = await Promise.all([
    tx.contentMediaRef.findMany({ where: { entryId, scope: 'REVISION', revisionId: fromRevisionId }, select: { fieldPath: true, mediaId: true } }),
    tx.contentEntryRef.findMany({
      where: { entryId, scope: 'REVISION', revisionId: fromRevisionId },
      select: { fieldPath: true, targetEntryId: true },
    }),
  ])
  if (mediaRefs.length > 0) {
    await tx.contentMediaRef.createMany({
      data: mediaRefs.map((ref) => ({ entryId, scope: 'REVISION' as const, revisionId: toRevisionId, fieldPath: ref.fieldPath, mediaId: ref.mediaId })),
    })
  }
  if (entryRefs.length > 0) {
    await tx.contentEntryRef.createMany({
      data: entryRefs.map((ref) => ({
        entryId,
        scope: 'REVISION' as const,
        revisionId: toRevisionId,
        fieldPath: ref.fieldPath,
        targetEntryId: ref.targetEntryId,
      })),
    })
  }
}
