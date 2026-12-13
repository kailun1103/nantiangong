import { type PathLike, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { RestoreService } from '../../src/modules/ops/restore.service'
import { createTestApp, type TestApp } from '../helpers'
import {
  confirmTestDatabase,
  expectFailedRestoreRun,
  expectMaintenanceIdle,
  expectOverwrittenError,
  latestRestoreRun,
  listDirs,
  prepareRestoreScenario,
  rejectionOf,
  type RestoreScenario,
  snapshotMedia,
} from './fixtures'

// 切換媒體目錄（以改名把暫存目錄換成 originals／variants）失敗時的處理。
// 改名失敗很難用真實檔案系統穩定重現（Windows 上通常是防毒或檔案總管暫時占用目錄），
// 這裡攔截 fs.rename，對指定的來源／目的地丟出錯誤，其餘呼叫照常執行。
interface RenameControl {
  // 每次改名前呼叫；丟出錯誤即模擬改名失敗
  hook: ((from: string, to: string) => void) | null
}

const renameControl: RenameControl = vi.hoisted(() => ({ hook: null }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: async (from: PathLike, to: PathLike) => {
      renameControl.hook?.(String(from), String(to))
      return actual.rename(from, to)
    },
  }
})

function fsError(code: string): Error {
  return Object.assign(new Error(`${code}: 模擬改名失敗`), { code })
}

describe('O03 還原：切換媒體目錄失敗', () => {
  let t: TestApp
  let mediaRoot: string

  beforeAll(async () => {
    t = await createTestApp()
    mediaRoot = t.config.storage.mediaRoot
  })

  afterEach(() => {
    renameControl.hook = null
  })

  afterAll(async () => {
    await t.close()
  })

  function restore(scenario: RestoreScenario) {
    return t.app.get(RestoreService).run({
      input: scenario.backupName,
      invocationCwd: t.config.storage.backupRoot,
      initiatedBy: '整合測試',
      confirmTarget: confirmTestDatabase(t),
    })
  }

  const live = (sub: string) => join(mediaRoot, sub)
  const isStaging = (path: string) => path.includes('.restore-staging-')
  const isPrevious = (path: string) => path.includes('.pre-restore-')

  it('目錄暫時被占用（EPERM）時改名會重試，還原最後成功', { timeout: 120_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'swap-retry')
    let attempts = 0
    renameControl.hook = (from, to) => {
      if (!isStaging(from) || to !== live('originals')) return
      attempts += 1
      if (attempts <= 2) throw fsError('EPERM')
    }

    const result = await restore(scenario)
    expect(attempts).toBe(3)
    const { media } = scenario.fixture
    expect(await snapshotMedia(mediaRoot)).toEqual({ [media.originalKey]: media.originalSha256, [media.variantKey]: media.variantSha256 })
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    expect(await listDirs(mediaRoot, '.pre-restore-')).toEqual([])
    expect((await latestRestoreRun(t.prisma)).status).toBe('SUCCEEDED')
    expect(result.media).toEqual({ originals: 1, variants: 1 })
    await expectMaintenanceIdle(t.prisma)
  })

  it('改名持續失敗：已換上的目錄移回原位，媒體維持還原前、不留下空的 .pre-restore 目錄；錯誤說明資料庫已被覆寫與回到原狀的指令', { timeout: 120_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'swap-rollback')
    let attempts = 0
    // originals 已換成功，接著把現有 variants 移開時持續失敗
    renameControl.hook = (from, to) => {
      if (from !== live('variants') || !isPrevious(to)) return
      attempts += 1
      throw fsError('EPERM')
    }

    const error = await rejectionOf(restore(scenario))
    // 暫時性錯誤最多試 5 次
    expect(attempts).toBe(5)
    await expectOverwrittenError(t, error, {
      backupName: scenario.backupName,
      reason: '切換媒體目錄失敗（可能有程式正在使用媒體檔，請停止 API 後重試）：EPERM',
      media: '仍是還原前的檔案（切換失敗，已移回原位）',
    })
    expect(String(error)).not.toContain('無法移回原目錄')

    // 媒體完全回到還原前（包含備份後才加入的檔案），切換用的空目錄也清掉；資料庫則已是備份內容
    expect(await snapshotMedia(mediaRoot)).toEqual(scenario.mediaBefore)
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    expect(await listDirs(mediaRoot, '.pre-restore-')).toEqual([])
    expect(await t.prisma.adminUser.count({ where: { id: scenario.marker.id } })).toBe(0)
    await scenario.login.agent.get('/api/v1/auth/me').expect(401)
    const run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: true, safetyBackup: true, error: '切換媒體目錄失敗' })
    await expectMaintenanceIdle(t.prisma)
  })

  it('移回也失敗：錯誤列出無法移回的目錄，還原前的媒體完整保留在 .pre-restore 目錄，不會被刪除', { timeout: 120_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'swap-stuck')
    let forwardAttempts = 0
    renameControl.hook = (from, to) => {
      // 非暫時性錯誤（EIO）：不重試
      if (from === live('variants') && isPrevious(to)) {
        forwardAttempts += 1
        throw fsError('EIO')
      }
      // 移回時，舊的 originals 回不去
      if (isPrevious(from) && to === live('originals')) throw fsError('EIO')
    }

    const error = await rejectionOf(restore(scenario))
    expect(forwardAttempts).toBe(1)
    const run = await latestRestoreRun(t.prisma)
    const previousDir = `.pre-restore-${run.id}`
    await expectOverwrittenError(t, error, {
      backupName: scenario.backupName,
      reason: '切換媒體目錄失敗',
      media: '切換失敗且無法移回原目錄：',
    })
    const message = String(error)
    expect(message).toContain(join(mediaRoot, previousDir, 'originals'))
    expect(message).toContain(`原本的媒體檔保留在 ${join(mediaRoot, previousDir)}，沒有刪除`)
    expectFailedRestoreRun(run, { databaseRestored: true, safetyBackup: true, error: '無法移回原目錄' })

    // 還原前的 originals 原封不動留在 .pre-restore 目錄；variants 從未移動；暫存目錄已清掉
    const expected: Record<string, string> = {}
    for (const [path, digest] of Object.entries(scenario.mediaBefore)) {
      expected[path.startsWith('originals/') ? `${previousDir}/${path}` : path] = digest
    }
    expect(await snapshotMedia(mediaRoot)).toEqual(expected)
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    await expectMaintenanceIdle(t.prisma)
  })

  it('移回成功，但 .pre-restore 目錄裡有其他檔案：目錄與檔案都保留不刪，錯誤訊息說明', { timeout: 120_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'swap-not-empty')
    let previousDir: string | null = null
    renameControl.hook = (from, to) => {
      if (from !== live('variants') || !isPrevious(to)) return
      // 切換途中有其他程式在暫存目錄放了檔案（例如同步軟體），接著改名失敗
      previousDir = dirname(to)
      writeFileSync(join(previousDir, 'someone-else.txt'), '不是還原程式的檔案')
      throw fsError('EIO')
    }

    const error = await rejectionOf(restore(scenario))
    expect(previousDir).not.toBeNull()
    const kept = previousDir ?? ''
    await expectOverwrittenError(t, error, {
      backupName: scenario.backupName,
      reason: '切換媒體目錄失敗',
      media: '仍是還原前的檔案（切換失敗，已移回原位）',
    })
    expect(String(error)).toContain(`${kept} 裡還有其他檔案，已保留未刪除`)

    // 目錄與裡面的檔案都還在；媒體目錄回到還原前
    expect(await readdir(kept)).toEqual(['someone-else.txt'])
    const { [`${basename(kept)}/someone-else.txt`]: stray, ...media } = await snapshotMedia(mediaRoot)
    expect(stray).toBeDefined()
    expect(media).toEqual(scenario.mediaBefore)
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    await expectMaintenanceIdle(t.prisma)
  })
})
