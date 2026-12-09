import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runInTransaction } from '../../src/database/transactions'
import { BackupService } from '../../src/modules/ops/backup.service'
import { tryMaintenanceXactLock } from '../../src/modules/ops/maintenance-lock'
import { parseDatabaseTarget } from '../../src/modules/ops/postgres-tools'
import { RestoreService } from '../../src/modules/ops/restore.service'
import { createAdminUser, createTestApp, errorCode, loginAs, resetDatabase, type TestApp } from '../helpers'
import { clearMediaRoot, createMediaFixture } from '../ops/fixtures'

// 跨模組：維護鎖同時用在「備份／還原」與「媒體永久刪除」。O03 驗了備份期間；這裡驗還原期間也擋住永久刪除

describe('QA：還原期間禁止媒體永久刪除', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    await clearMediaRoot(t.config.storage.mediaRoot)
  })

  it('還原持有維護鎖的每個階段，交易級檢查都取不到鎖；永久刪除回 409 MAINTENANCE_LOCKED；還原後可刪除', { timeout: 180_000 }, async () => {
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const media = await createMediaFixture(t.prisma, t.config.storage.mediaRoot, { trashed: true })
    const backupRoot = t.config.storage.backupRoot
    await t.app.get(BackupService).run({ output: 'qa-lock', invocationCwd: backupRoot, initiatedBy: 'QA 整合測試' })

    const { agent } = await loginAs(t, supervisor)
    const stages: string[] = []
    let purgeChecked = false
    await t.app.get(RestoreService).run({
      input: 'qa-lock',
      invocationCwd: backupRoot,
      initiatedBy: 'QA 整合測試',
      confirmTarget: async () => parseDatabaseTarget(t.config.database.url).database,
      onProgress: async (event) => {
        // 'lock' 事件在取得鎖之前送出；之後每個階段都應持有鎖
        if (event.stage === 'lock') return
        stages.push(event.stage)
        expect(await runInTransaction(t.prisma, (tx) => tryMaintenanceXactLock(tx)), `階段 ${event.stage}`).toBe(false)
        if (!purgeChecked) {
          // 第一個階段（還原前快照）時資料庫尚未覆寫，登入仍有效：實際呼叫永久刪除端點
          const response = await agent.delete(`/api/v1/admin/media/${media.id}`)
          expect(response.status).toBe(409)
          expect(errorCode(response.body)).toBe('MAINTENANCE_LOCKED')
          expect(await t.prisma.mediaAsset.count({ where: { id: media.id } })).toBe(1)
          purgeChecked = true
        }
      },
    })
    expect(purgeChecked).toBe(true)
    expect(stages).toEqual(expect.arrayContaining(['snapshot', 'media', 'verify', 'done']))

    // 還原結束後鎖已釋放；舊登入被撤銷，重新登入後可永久刪除（還原後媒體仍在回收桶）
    expect(await runInTransaction(t.prisma, (tx) => tryMaintenanceXactLock(tx))).toBe(true)
    await agent.get('/api/v1/auth/me').expect(401)
    const again = await loginAs(t, supervisor)
    await again.agent.delete(`/api/v1/admin/media/${media.id}`).expect(204)
    expect(await t.prisma.mediaAsset.count({ where: { id: media.id } })).toBe(0)
    expect(await t.prisma.auditLog.count({ where: { action: 'media.purged', resourceId: media.id } })).toBe(1)
  })
})
