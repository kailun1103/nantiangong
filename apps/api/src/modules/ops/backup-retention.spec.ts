import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pruneExpiredBackups } from './backup-retention'

describe('pruneExpiredBackups（備份最多保留 90 天）', () => {
  const NOW = new Date('2026-12-26T04:00:00Z')
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'nantiangong-retention-'))
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  it('刪除過期的自動備份；未過期、自行命名與其他檔案都不動', async () => {
    for (const name of ['backup-20260926-120000', 'pre-restore-20260101-000000', 'backup-20260928-120000', 'before-move', 'recent']) {
      await mkdir(join(root, name))
      await writeFile(join(root, name, 'database.dump'), 'x')
    }
    await writeFile(join(root, 'before-move', 'manifest.json'), JSON.stringify({ createdAt: '2026-01-01T00:00:00Z' }))
    await writeFile(join(root, 'recent', 'manifest.json'), JSON.stringify({ createdAt: '2026-12-01T00:00:00Z' }))
    await writeFile(join(root, 'backup-20260101-000000'), '不是資料夾')

    const result = await pruneExpiredBackups(root, NOW)

    expect(result.removed.sort()).toEqual(['backup-20260926-120000', 'pre-restore-20260101-000000'])
    expect(result.needsReview).toEqual(['before-move'])
    expect((await readdir(root)).sort()).toEqual(['backup-20260101-000000', 'backup-20260928-120000', 'before-move', 'recent'])
  })

  it('備份目錄尚未建立時不視為錯誤', async () => {
    expect(await pruneExpiredBackups(join(root, 'none'), NOW)).toEqual({ removed: [], needsReview: [] })
  })
})
