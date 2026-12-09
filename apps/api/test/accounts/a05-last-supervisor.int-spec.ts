import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createTestApp, errorCode, loginAs, resetDatabase, type TestApp } from '../helpers'

type Change = { role: 'ADMIN' } | { status: 'DISABLED' }

const CHANGES: Array<[Change, Change]> = [
  [{ role: 'ADMIN' }, { role: 'ADMIN' }],
  [{ status: 'DISABLED' }, { status: 'DISABLED' }],
  [{ role: 'ADMIN' }, { status: 'DISABLED' }],
  [{ status: 'DISABLED' }, { role: 'ADMIN' }],
]

describe('A05：最後一位啟用主管保護（含兩位主管同時操作）', () => {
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

  async function activeSupervisorCount(): Promise<number> {
    return testApp.prisma.adminUser.count({ where: { role: 'SUPERVISOR', status: 'ACTIVE' } })
  }

  it('唯一的主管不能降級或停用自己；邀請中的主管不算接班', async () => {
    const only = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    await createAdminUser(testApp.prisma, { role: 'SUPERVISOR', status: 'INVITED', password: null })
    await createAdminUser(testApp.prisma, { role: 'SUPERVISOR', status: 'DISABLED' })
    const { agent } = await loginAs(testApp, only)

    for (const change of [{ role: 'ADMIN' }, { status: 'DISABLED' }, { role: 'ADMIN', status: 'DISABLED' }]) {
      const response = await agent.patch(`/api/v1/admin/users/${only.id}`).send(change)
      expect(response.status).toBe(409)
      expect(errorCode(response.body)).toBe('LAST_SUPERVISOR')
    }
    expect(await activeSupervisorCount()).toBe(1)
    // 被擋下後原本的登入仍有效
    await agent.get('/api/v1/auth/me').expect(200)
  })

  it('有其他啟用中的主管時可以降級', async () => {
    const a = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const b = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(testApp, a)
    await agent.patch(`/api/v1/admin/users/${b.id}`).send({ role: 'ADMIN' }).expect(200)
    const again = await agent.patch(`/api/v1/admin/users/${a.id}`).send({ role: 'ADMIN' })
    expect(errorCode(again.body)).toBe('LAST_SUPERVISOR')
  })

  it.each(CHANGES)('兩位主管同時互相變更（%o／%o）：至少保留一位 ACTIVE SUPERVISOR', async (changeOfB, changeOfA) => {
    for (let round = 0; round < 4; round += 1) {
      await resetDatabase(testApp.prisma)
      const a = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR', displayName: '主管甲' })
      const b = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR', displayName: '主管乙' })
      const { agent: agentA } = await loginAs(testApp, a)
      const { agent: agentB } = await loginAs(testApp, b)

      const [byA, byB] = await Promise.all([
        agentA.patch(`/api/v1/admin/users/${b.id}`).send(changeOfB),
        agentB.patch(`/api/v1/admin/users/${a.id}`).send(changeOfA),
      ])

      expect(await activeSupervisorCount()).toBe(1)
      const statuses = [byA.status, byB.status].sort()
      // 一個成功；另一個因最後主管保護（409）或操作者已被降級／登入失效（403／401）而失敗
      expect(statuses.filter((status) => status === 200)).toHaveLength(1)
      for (const response of [byA, byB]) {
        if (response.status !== 200) expect(['LAST_SUPERVISOR', 'FORBIDDEN', 'UNAUTHENTICATED']).toContain(errorCode(response.body))
      }
    }
  })

  it('三位主管同時把另外兩位停用：仍至少一位', async () => {
    const supervisors = await Promise.all(
      [0, 1, 2].map((i) => createAdminUser(testApp.prisma, { role: 'SUPERVISOR', displayName: `主管${i}` })),
    )
    const agents = await Promise.all(supervisors.map(async (user) => (await loginAs(testApp, user)).agent))
    await Promise.all(
      agents.flatMap((agent, i) =>
        supervisors
          .filter((_, j) => j !== i)
          .map((target) => agent.patch(`/api/v1/admin/users/${target.id}`).send({ status: 'DISABLED' })),
      ),
    )
    expect(await activeSupervisorCount()).toBeGreaterThanOrEqual(1)
  })
})
