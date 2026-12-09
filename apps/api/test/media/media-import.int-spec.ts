import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MediaImportService } from '../../src/modules/media/media-import.service'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import { makeJpeg, makePng } from './media-fixtures'

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

describe('media:import 匯入（M01）', () => {
  let t: TestApp
  let sourceDir: string
  let outsideDir: string
  let manifestPath: string

  // 相對專案根目錄的路徑（manifest 格式）
  const rel = (path: string): string => relative(t.config.storage.repoRoot, path).split(sep).join('/')

  beforeAll(async () => {
    t = await createTestApp()
    const base = join(t.config.storage.mediaRoot, '..', 'import-fixture')
    rmSync(base, { recursive: true, force: true })
    sourceDir = join(base, 'source')
    outsideDir = join(base, 'outside')
    mkdirSync(join(sourceDir, 'photos'), { recursive: true })
    mkdirSync(outsideDir, { recursive: true })
    manifestPath = join(base, 'photo-index.csv')
  })
  afterAll(async () => {
    await t.close()
  })
  beforeEach(() => resetDatabase(t.prisma))

  it('逐列驗證後匯入；第二次全部判為重複；失敗明確列出；來源檔不變', async () => {
    const a = await makeJpeg(900, 600, { seed: 11, orientation: 6 })
    const b = await makePng(320, 200, 12)
    const tampered = await makeJpeg(200, 200, { seed: 13 })
    // 截斷的 JPEG（檔頭完整、影像不完整）與改了副檔名的文字檔
    const fullBroken = await makeJpeg(800, 600, { seed: 14 })
    const broken = fullBroken.subarray(0, Math.floor(fullBroken.length * 0.6))
    const fake = Buffer.from('這不是圖片，只是改了副檔名')
    const pathA = join(sourceDir, 'photos', '神明 A.jpg')
    const pathB = join(sourceDir, 'photos', 'B.png')
    const pathTampered = join(sourceDir, 'photos', 'tampered.jpg')
    const pathOutside = join(outsideDir, 'outside.jpg')
    const pathBroken = join(sourceDir, 'photos', 'broken.jpg')
    const pathFake = join(sourceDir, 'photos', 'fake.jpg')
    writeFileSync(pathA, a)
    writeFileSync(pathB, b)
    writeFileSync(pathTampered, tampered)
    writeFileSync(pathOutside, a)
    writeFileSync(pathBroken, broken)
    writeFileSync(pathFake, fake)

    const rows = [
      ['filename', 'relative_path', 'source_archive', 'archive_entry', 'bytes', 'sha256'],
      ['神明 A.jpg', rel(pathA), '1 神明形象照.zip', '12_1 神明形象照/神明 A.jpg', String(a.length), sha256(a)],
      ['B.png', rel(pathB), 'x.zip', 'B.png', String(b.length), sha256(b)],
      // 同一檔案在清單出現兩次：第二筆為重複
      ['B 副本.png', rel(pathB), 'x.zip', 'B.png', String(b.length), sha256(b)],
      ['missing.jpg', rel(join(sourceDir, 'photos', 'missing.jpg')), '', '', '100', 'a'.repeat(64)],
      ['tampered.jpg', rel(pathTampered), '', '', String(tampered.length), 'b'.repeat(64)],
      ['size.jpg', rel(pathTampered), '', '', String(tampered.length + 1), sha256(tampered)],
      ['outside.jpg', rel(pathOutside), '', '', String(a.length), sha256(a)],
      ['bad-hash.jpg', rel(pathA), '', '', String(a.length), 'not-a-hash'],
      ['broken.jpg', rel(pathBroken), '', '', String(broken.length), sha256(broken)],
      ['fake.jpg', rel(pathFake), '', '', String(fake.length), sha256(fake)],
    ]
    writeFileSync(manifestPath, `﻿${rows.map((row) => row.map((cell) => `"${cell}"`).join(',')).join('\r\n')}\r\n`)

    const before = [pathA, pathB, pathTampered, pathBroken, pathFake].map((path) => ({ path, hash: sha256(readFileSync(path)), mtime: statSync(path).mtimeMs }))
    const importer = t.app.get(MediaImportService)

    const first = await importer.run({ manifest: rel(manifestPath), sourceRoot: sourceDir })
    expect(first).toMatchObject({ total: 10, imported: 2, duplicates: 1, failed: 7, processingFailed: 0 })
    const reasons = Object.fromEntries(first.items.filter((item) => item.outcome === 'failed').map((item) => [item.filename, item.reason]))
    expect(reasons['missing.jpg']).toBe('找不到檔案')
    expect(reasons['tampered.jpg']).toBe('SHA-256 與清單不符')
    expect(reasons['size.jpg']).toContain('檔案大小不符')
    expect(reasons['outside.jpg']).toContain('路徑不在')
    expect(reasons['bad-hash.jpg']).toContain('sha256')
    // 錯誤訊息只出現一次，不在括號內重複
    expect(reasons['broken.jpg']).toBe('圖片損壞或不完整，無法解碼')
    expect(reasons['fake.jpg']).toBe('無法辨識的檔案，只接受 JPEG、PNG、WebP 圖片')

    const assets = await t.prisma.mediaAsset.findMany({ orderBy: { originalFilename: 'asc' } })
    expect(assets.map((asset) => [asset.originalFilename, asset.title, asset.category, asset.status, asset.createdById])).toEqual([
      ['B.png', 'B.png', '未分類', 'READY', null],
      ['神明 A.jpg', '神明 A.jpg', '未分類', 'READY', null],
    ])
    const imported = assets.find((asset) => asset.originalFilename === '神明 A.jpg')
    expect([imported?.width, imported?.height]).toEqual([600, 900])
    expect(await t.prisma.mediaVariant.count()).toBe(8)
    const audit = await t.prisma.auditLog.findFirst({ where: { action: 'media.imported', resourceId: imported?.id } })
    expect(readPath(audit?.changes, 'sourcePath', 'to')).toBe(rel(pathA))

    const second = await importer.run({ manifest: rel(manifestPath), sourceRoot: sourceDir })
    expect(second).toMatchObject({ total: 10, imported: 0, duplicates: 3, failed: 7 })
    expect(await t.prisma.mediaAsset.count()).toBe(2)

    const runs = await t.prisma.maintenanceRun.findMany({ orderBy: { startedAt: 'asc' } })
    expect(runs).toHaveLength(2)
    expect(runs.map((run) => [run.kind, run.status, run.manifestPath])).toEqual([
      ['MEDIA_IMPORT', 'FAILED', rel(manifestPath)],
      ['MEDIA_IMPORT', 'FAILED', rel(manifestPath)],
    ])
    expect(readPath(runs[0]?.result, 'imported')).toBe(2)
    expect(readPath(runs[1]?.result, 'duplicates')).toBe(3)

    for (const item of before) {
      expect(sha256(readFileSync(item.path))).toBe(item.hash)
      expect(statSync(item.path).mtimeMs).toBe(item.mtime)
    }
  })

  it('全部成功時維護紀錄為 SUCCEEDED；manifest 缺欄位直接失敗', async () => {
    const c = await makeJpeg(400, 300, { seed: 21 })
    const pathC = join(sourceDir, 'photos', 'C.jpg')
    writeFileSync(pathC, c)
    writeFileSync(manifestPath, `filename,relative_path,bytes,sha256\nC.jpg,${rel(pathC)},${c.length},${sha256(c)}\n`)
    const importer = t.app.get(MediaImportService)
    const summary = await importer.run({ manifest: rel(manifestPath), sourceRoot: sourceDir })
    expect(summary).toMatchObject({ total: 1, imported: 1, failed: 0 })
    const run = await t.prisma.maintenanceRun.findFirstOrThrow({ where: { id: summary.runId } })
    expect(run.status).toBe('SUCCEEDED')

    writeFileSync(manifestPath, 'filename,bytes\nC.jpg,1\n')
    await expect(importer.run({ manifest: rel(manifestPath), sourceRoot: sourceDir })).rejects.toThrow('manifest 缺少欄位')
  })
})
