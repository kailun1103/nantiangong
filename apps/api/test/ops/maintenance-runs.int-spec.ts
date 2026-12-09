import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'

// GET /admin/maintenance/runs：主管限定、唯讀、不接受指令或路徑
describe('GET /admin/maintenance/runs', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
  })

  it('未登入 401、一般管理員 403', async () => {
    await t.http().get('/api/v1/admin/maintenance/runs').expect(401)
    const admin = await createAdminUser(t.prisma, { role: 'ADMIN' })
    const { agent } = await loginAs(t, admin)
    const response = await agent.get('/api/v1/admin/maintenance/runs').expect(403)
    expect(errorCode(response.body)).toBe('FORBIDDEN')
  })

  it('主管可看最近結果、依種類篩選；中斷的執行中紀錄標示 interrupted；沒有任何觸發端點', async () => {
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR', displayName: '林主管' })
    await t.prisma.maintenanceRun.createMany({
      data: [
        {
          kind: 'MEDIA_IMPORT',
          status: 'SUCCEEDED',
          startedAt: new Date('2026-12-08T01:00:00Z'),
          finishedAt: new Date('2026-12-08T01:02:00Z'),
          initiatedBy: '本機指令（tester）',
          // 媒體匯入記的是 CSV 路徑，不是備份資料夾
          manifestPath: 'assets/photo-index.csv',
          result: { imported: 61, duplicates: 0, failed: 0 },
        },
        {
          kind: 'BACKUP',
          status: 'FAILED',
          startedAt: new Date('2026-12-08T02:00:00Z'),
          finishedAt: new Date('2026-12-08T02:00:05Z'),
          initiatedBy: '本機指令（tester）',
          result: { backupName: 'nightly', error: '媒體檔案不存在 1 個', password: 'should-not-leak' },
        },
        {
          kind: 'BACKUP',
          status: 'RUNNING',
          startedAt: new Date('2026-12-08T03:00:00Z'),
          initiatedBy: '本機指令（tester）',
          initiatedById: supervisor.id,
        },
      ],
    })
    const { agent } = await loginAs(t, supervisor)
    const response = await agent.get('/api/v1/admin/maintenance/runs').expect(200)
    expect(readPath(response.body, 'meta')).toEqual({ page: 1, pageSize: 20, total: 3 })
    expect(readPath(response.body, 'data', '0')).toMatchObject({
      kind: 'BACKUP',
      status: 'RUNNING',
      interrupted: true,
      usable: false,
      initiatedByUser: { id: supervisor.id, displayName: '林主管' },
    })
    expect(readPath(response.body, 'data', '1')).toMatchObject({
      kind: 'BACKUP',
      status: 'FAILED',
      usable: false,
      backupName: 'nightly',
      errorMessage: '媒體檔案不存在 1 個',
      durationMs: 5000,
    })
    expect(JSON.stringify(response.body)).not.toContain('should-not-leak')
    expect(readPath(response.body, 'data', '2')).toMatchObject({
      kind: 'MEDIA_IMPORT',
      summary: { imported: 61, duplicates: 0, failed: 0 },
      interrupted: false,
      backupName: null,
      backupPath: null,
      usable: false,
    })

    const imports = await agent.get('/api/v1/admin/maintenance/runs').query({ kind: 'MEDIA_IMPORT' }).expect(200)
    expect(readPath(imports.body, 'meta', 'total')).toBe(1)

    for (const query of [{ kind: 'SHELL' }, { command: 'rm -rf /' }, { path: 'C:\\' }, { output: 'storage/backups/x' }]) {
      const bad = await agent.get('/api/v1/admin/maintenance/runs').query(query).expect(400)
      expect(errorCode(bad.body)).toBe('VALIDATION_ERROR')
    }
    await agent.post('/api/v1/admin/maintenance/runs').send({ kind: 'BACKUP' }).expect(404)
    await agent.post('/api/v1/admin/maintenance/backup').send({}).expect(404)
    await agent.post('/api/v1/admin/maintenance/restore').send({ input: 'x' }).expect(404)
  })
})
