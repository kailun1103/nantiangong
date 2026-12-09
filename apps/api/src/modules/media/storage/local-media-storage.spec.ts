import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseAppConfig } from '../../../config/app-config'
import { LocalMediaStorage } from './local-media-storage.service'
import { isValidStorageKey, originalKey, variantKey } from './media-storage'

const BASE_ENV = {
  APP_ORIGIN: 'http://localhost:5173',
  INTERNAL_API_ORIGIN: 'http://127.0.0.1:3000',
  WEB_PORT: '5173',
  API_PORT: '3000',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  SESSION_SECRET: 'x'.repeat(40),
  SESSION_COOKIE_SECURE: 'false',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  MAIL_FROM: 'test <no-reply@example.test>',
  BACKUP_ROOT: 'backups',
  MEDIA_MAX_UPLOAD_BYTES: '1000',
  MEDIA_MAX_PIXELS: '1000',
  MEDIA_PROCESS_CONCURRENCY: '1',
}

describe('storage key', () => {
  it('只接受 originals／variants 下的相對路徑', () => {
    const id = '0a1b2c3d-0000-4000-8000-000000000000'
    expect(originalKey(id, 'jpg')).toBe(`originals/0a/${id}.jpg`)
    expect(variantKey(id, 'w400', 'abc123')).toBe(`variants/0a/${id}/w400-abc123.webp`)
    expect(isValidStorageKey(originalKey(id, 'jpg'))).toBe(true)
    for (const bad of ['../etc/passwd', 'originals/../../x', '/originals/a.jpg', 'originals\\a.jpg', 'staging/a', 'originals/./a', 'originals/', 'C:/x']) {
      expect(isValidStorageKey(bad)).toBe(false)
    }
  })
})

describe('LocalMediaStorage', () => {
  let root: string
  let storage: LocalMediaStorage

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'ntg-media-'))
    storage = new LocalMediaStorage(parseAppConfig({ ...BASE_ENV, MEDIA_ROOT: root }, root))
    await storage.ensureReady()
  })
  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('staging 檔移入正式位置，不覆寫既有檔案', async () => {
    const first = storage.createStagingPath('upload', '.upload')
    writeFileSync(first, 'one')
    await storage.commitStagedFile(first, 'originals/aa/a.jpg')
    expect(readFileSync(join(root, 'originals', 'aa', 'a.jpg'), 'utf8')).toBe('one')
    expect(existsSync(first)).toBe(false)

    const second = storage.createStagingPath('upload')
    writeFileSync(second, 'two')
    await expect(storage.commitStagedFile(second, 'originals/aa/a.jpg')).rejects.toThrow('拒絕覆寫')
    expect(readFileSync(join(root, 'originals', 'aa', 'a.jpg'), 'utf8')).toBe('one')
  })

  it('拒絕路徑跳脫與 staging 以外的暫存路徑', async () => {
    expect(() => storage.localPath('originals/../../outside.txt')).toThrow('不合法')
    const outside = join(root, 'outside.txt')
    writeFileSync(outside, 'x')
    await expect(storage.commitStagedFile(outside, 'originals/aa/b.jpg')).rejects.toThrow('staging')
    await expect(storage.removeStaging(join(root, 'staging', '..', 'outside.txt'))).rejects.toThrow('staging')
    expect(existsSync(outside)).toBe(true)
    expect(storage.isStagingPath(join(root, 'staging'))).toBe(false)
  })

  it('刪除只移除指定 key，並清掉空目錄；不存在視為成功', async () => {
    const a = storage.createStagingPath('a')
    const b = storage.createStagingPath('b')
    writeFileSync(a, 'a')
    writeFileSync(b, 'b')
    await storage.commitStagedFile(a, 'variants/aa/id1/w400-x.webp')
    await storage.commitStagedFile(b, 'variants/aa/id2/w400-y.webp')
    await storage.remove('variants/aa/id1/w400-x.webp')
    expect(existsSync(join(root, 'variants', 'aa', 'id1'))).toBe(false)
    expect(existsSync(join(root, 'variants', 'aa', 'id2', 'w400-y.webp'))).toBe(true)
    await expect(storage.remove('variants/aa/id1/w400-x.webp')).resolves.toBeUndefined()
    expect(await storage.openRead('variants/aa/id1/w400-x.webp')).toBeNull()
  })

  it('只清除過期的 staging 暫存檔', async () => {
    const path = storage.createStagingPath('old')
    writeFileSync(path, 'x')
    expect(await storage.cleanupStaging(60_000)).toBe(0)
    expect(await storage.cleanupStaging(-1)).toBe(1)
    expect(existsSync(path)).toBe(false)
  })
})
