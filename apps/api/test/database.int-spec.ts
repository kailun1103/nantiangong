import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  getDatabaseErrorInfo,
  isCheckViolation,
  isExclusionViolation,
  isForeignKeyViolation,
  isUniqueViolation,
  lockRowsForUpdate,
  runInTransaction,
  runInTransactionWithRetry,
} from '../src/database'
import { mapException } from '../src/common/errors/exception-mapper'
import { AuditService } from '../src/modules/audit/audit.service'
import { createTestApp, resetDatabase, type TestApp } from './helpers'

const HOUR = 60 * 60 * 1000

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('預期操作失敗')
}

describe('資料庫限制與交易工具', () => {
  let testApp: TestApp

  beforeAll(async () => {
    testApp = await createTestApp()
  })

  afterAll(async () => {
    await testApp.close()
  })

  beforeEach(async () => {
    await resetDatabase(testApp.prisma)
  })

  function slot(startHour: number, endHour: number, capacity = 2): Promise<{ id: string }> {
    const base = Date.UTC(2027, 0, 1, 0, 0, 0)
    return testApp.prisma.appointmentSlot.create({
      data: { startsAt: new Date(base + startHour * HOUR), endsAt: new Date(base + endHour * HOUR), capacity },
      select: { id: true },
    })
  }

  async function contentEntry(kind: 'SERVICE' | 'HOME', slug: string | null, key: string | null = null) {
    return testApp.prisma.contentEntry.create({
      data: { kind, slug, key, draftPayload: {} },
      select: { id: true },
    })
  }

  it('時段：允許前後相接，重疊時以 exclusion constraint 拒絕並對應 409', async () => {
    await slot(9, 10)
    await slot(10, 11)
    const error = await captureError(slot(10, 12))
    expect(isExclusionViolation(error, 'appointment_slots_no_overlap')).toBe(true)
    expect(getDatabaseErrorInfo(error)?.sqlState).toBe('23P01')
    expect(mapException(error)).toMatchObject({ status: 409, code: 'CONFLICT' })
  })

  it('時段：結束需晚於開始、名額至少 1', async () => {
    expect(isCheckViolation(await captureError(slot(12, 12)), 'appointment_slots_time_range_check')).toBe(true)
    expect(isCheckViolation(await captureError(slot(13, 14, 0)), 'appointment_slots_capacity_check')).toBe(true)
  })

  it('內容：kind＋slug 唯一、單筆內容必須有 key', async () => {
    await contentEntry('SERVICE', 'blessing')
    expect(isUniqueViolation(await captureError(contentEntry('SERVICE', 'blessing')))).toBe(true)
    expect(isCheckViolation(await captureError(contentEntry('HOME', null)), 'content_entries_singleton_key_check')).toBe(
      true,
    )
    await contentEntry('HOME', null, 'main')
    expect(isUniqueViolation(await captureError(contentEntry('HOME', null, 'main')))).toBe(true)
  })

  it('內容：公開版本與 REVISION 引用必須屬於同一 entry', async () => {
    const entryA = await contentEntry('SERVICE', 'a')
    const entryB = await contentEntry('SERVICE', 'b')
    const revisionB = await testApp.prisma.contentRevision.create({
      data: { entryId: entryB.id, revisionNo: 1, payload: {} },
    })
    expect(
      isForeignKeyViolation(
        await captureError(
          testApp.prisma.contentEntry.update({ where: { id: entryA.id }, data: { publishedRevisionId: revisionB.id } }),
        ),
      ),
    ).toBe(true)
    await testApp.prisma.contentEntry.update({ where: { id: entryB.id }, data: { publishedRevisionId: revisionB.id } })
    expect(
      isUniqueViolation(
        await captureError(testApp.prisma.contentRevision.create({ data: { entryId: entryB.id, revisionNo: 1, payload: {} } })),
      ),
    ).toBe(true)

    const target = await contentEntry('SERVICE', 'target')
    const crossEntryRef = testApp.prisma.contentEntryRef.create({
      data: { entryId: entryA.id, scope: 'REVISION', revisionId: revisionB.id, fieldPath: 'x', targetEntryId: target.id },
    })
    expect(isForeignKeyViolation(await captureError(crossEntryRef))).toBe(true)
  })

  it('內容引用：scope 與 revision_id 一致，草稿／版本各自 field_path 唯一', async () => {
    const entry = await contentEntry('SERVICE', 'refs')
    const target = await contentEntry('SERVICE', 'target')
    const revision = await testApp.prisma.contentRevision.create({ data: { entryId: entry.id, revisionNo: 1, payload: {} } })

    const draftWithRevision = testApp.prisma.contentEntryRef.create({
      data: { entryId: entry.id, scope: 'DRAFT', revisionId: revision.id, fieldPath: 'a', targetEntryId: target.id },
    })
    expect(isCheckViolation(await captureError(draftWithRevision), 'content_entry_refs_scope_revision_check')).toBe(true)

    await testApp.prisma.contentEntryRef.create({
      data: { entryId: entry.id, scope: 'DRAFT', fieldPath: 'featured.0', targetEntryId: target.id },
    })
    const duplicateDraft = testApp.prisma.contentEntryRef.create({
      data: { entryId: entry.id, scope: 'DRAFT', fieldPath: 'featured.0', targetEntryId: target.id },
    })
    expect(isUniqueViolation(await captureError(duplicateDraft), 'content_entry_refs_draft_field_key')).toBe(true)

    // 同一 field_path 可同時存在於草稿與版本
    await testApp.prisma.contentEntryRef.create({
      data: { entryId: entry.id, scope: 'REVISION', revisionId: revision.id, fieldPath: 'featured.0', targetEntryId: target.id },
    })
    const duplicateRevision = testApp.prisma.contentEntryRef.create({
      data: { entryId: entry.id, scope: 'REVISION', revisionId: revision.id, fieldPath: 'featured.0', targetEntryId: target.id },
    })
    expect(isUniqueViolation(await captureError(duplicateRevision), 'content_entry_refs_revision_field_key')).toBe(true)
  })

  it('預約服務：content_entry_id 唯一；有歷史資料時不可刪除（RESTRICT）', async () => {
    const entry = await contentEntry('SERVICE', 'svc')
    const service = await testApp.prisma.bookingService.create({ data: { code: 'svc', contentEntryId: entry.id } })
    expect(
      isUniqueViolation(await captureError(testApp.prisma.bookingService.create({ data: { code: 'svc2', contentEntryId: entry.id } }))),
    ).toBe(true)
    expect(isForeignKeyViolation(await captureError(testApp.prisma.contentEntry.delete({ where: { id: entry.id } })))).toBe(
      true,
    )
    expect(service.bookingEnabled).toBe(false)
  })

  it('lockRowsForUpdate：鎖住的資料列讓其他交易等待', async () => {
    const first = await slot(1, 2)
    const second = await slot(2, 3)
    let releaseLock: () => void = () => undefined
    const lockReleased = new Promise<void>((resolve) => {
      releaseLock = resolve
    })
    let lockAcquired: () => void = () => undefined
    const lockHeld = new Promise<void>((resolve) => {
      lockAcquired = resolve
    })

    const holder = runInTransaction(testApp.prisma, async (tx) => {
      const locked = await lockRowsForUpdate(tx, 'appointment_slots', [second.id, first.id, first.id])
      expect(locked).toEqual([first.id, second.id].sort())
      lockAcquired()
      await lockReleased
    })
    await lockHeld

    const blocked = await captureError(
      runInTransaction(testApp.prisma, async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '200ms'`
        await lockRowsForUpdate(tx, 'appointment_slots', [first.id])
      }),
    )
    expect(getDatabaseErrorInfo(blocked)?.sqlState).toBe('55P03')
    releaseLock()
    await holder

    const missing = await runInTransaction(testApp.prisma, (tx) =>
      lockRowsForUpdate(tx, 'appointment_slots', ['00000000-0000-4000-8000-000000000000']),
    )
    expect(missing).toEqual([])
  })

  it('runInTransactionWithRetry：真實的 40001 錯誤會整個交易重跑', async () => {
    let attempts = 0
    const result = await runInTransactionWithRetry(
      testApp.prisma,
      async (tx) => {
        attempts += 1
        await tx.adminUser.create({ data: { emailNormalized: `retry-${attempts}@example.test`, displayName: 'r' } })
        if (attempts === 1) {
          await tx.$executeRawUnsafe(`DO $$ BEGIN RAISE EXCEPTION 'simulated' USING ERRCODE = '40001'; END $$`)
        }
        return attempts
      },
      { retry: { baseDelayMs: 1 } },
    )
    expect(result).toBe(2)
    // 第一次的寫入已隨交易回滾
    expect(await testApp.prisma.adminUser.count()).toBe(1)
  })

  it('AuditService：可在交易內寫入、隨交易回滾，並剔除敏感鍵', async () => {
    const audit = testApp.app.get(AuditService)
    await captureError(
      runInTransaction(testApp.prisma, async (tx) => {
        await audit.record({ actorId: null, resourceType: 'test', resourceId: '1', action: 'test.rollback' }, tx)
        throw new Error('rollback')
      }),
    )
    expect(await testApp.prisma.auditLog.count()).toBe(0)

    await audit.record({
      actorId: null,
      resourceType: 'admin_user',
      resourceId: 'x',
      action: 'admin_user.updated',
      changes: { role: { from: 'ADMIN', to: 'SUPERVISOR' }, passwordHash: 'h', resetToken: 't' },
      requestId: 'req-1',
    })
    const [log] = await testApp.prisma.auditLog.findMany()
    expect(log?.changes).toEqual({ role: { from: 'ADMIN', to: 'SUPERVISOR' } })
    expect(log?.requestId).toBe('req-1')
  })
})
