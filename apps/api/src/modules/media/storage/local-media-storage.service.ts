import { randomUUID } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { access, copyFile, mkdir, readdir, rename, rm, rmdir, stat, unlink } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Readable } from 'node:stream'
import { Injectable } from '@nestjs/common'
import { AppConfig } from '../../../config/app-config'
import { isValidStorageKey, MediaStorage } from './media-storage'

const STAGING_DIR = 'staging'
const TOP_LEVEL_DIRS = ['originals', 'variants', STAGING_DIR] as const

// Windows 上防毒或同步程式可能短暫鎖住檔案；這些錯誤稍後重試
const TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

function errorCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined
  const code: unknown = Reflect.get(error, 'code')
  return typeof code === 'string' ? code : undefined
}

async function withFsRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      const code = errorCode(error)
      if (attempt >= 5 || code === undefined || !TRANSIENT_FS_CODES.has(code)) throw error
      await delay(50 * attempt)
    }
  }
}

// 本機檔案系統 adapter：MEDIA_ROOT 下的 originals／variants／staging
@Injectable()
export class LocalMediaStorage extends MediaStorage {
  private readonly root: string
  private readonly stagingRoot: string

  constructor(config: AppConfig) {
    super()
    this.root = resolve(config.storage.mediaRoot)
    this.stagingRoot = join(this.root, STAGING_DIR)
  }

  async ensureReady(): Promise<void> {
    for (const dir of TOP_LEVEL_DIRS) await mkdir(join(this.root, dir), { recursive: true })
  }

  createStagingPath(label: string, extension = ''): string {
    const safeLabel = label.replace(/[^A-Za-z0-9-]/g, '').slice(0, 32) || 'file'
    const safeExtension = /^\.[A-Za-z0-9]{1,8}$/.test(extension) ? extension : ''
    return join(this.stagingRoot, `${safeLabel}-${randomUUID()}${safeExtension}`)
  }

  isStagingPath(path: string): boolean {
    // resolve 會先消去 . 與 ..，因此只需確認位於 staging 目錄之下
    const resolved = resolve(path)
    return resolved.startsWith(this.stagingRoot + sep) && relative(this.stagingRoot, resolved) !== ''
  }

  localPath(key: string): string {
    if (!isValidStorageKey(key)) throw new Error(`不合法的 storage key：${key}`)
    const resolved = resolve(this.root, ...key.split('/'))
    if (!resolved.startsWith(this.root + sep)) throw new Error(`storage key 超出媒體目錄：${key}`)
    return resolved
  }

  async commitStagedFile(stagingPath: string, key: string): Promise<void> {
    if (!this.isStagingPath(stagingPath)) throw new Error('暫存檔不在 staging 目錄內')
    const target = this.localPath(key)
    for (let attempt = 1; ; attempt += 1) {
      await mkdir(dirname(target), { recursive: true })
      if (await pathExists(target)) throw new Error(`目標檔案已存在，拒絕覆寫：${key}`)
      try {
        await withFsRetry(() => rename(stagingPath, target))
        return
      } catch (error) {
        const code = errorCode(error)
        // 同時永久刪除同一分層目錄的最後一個檔案時，剛建立的空目錄可能被清掉；暫存檔還在就重建目錄再試
        if (code === 'ENOENT' && attempt < 3 && (await pathExists(stagingPath))) continue
        // 跨磁碟時改為獨占複製（COPYFILE_EXCL 不覆寫既有檔案）後刪除暫存
        if (code !== 'EXDEV') throw error
        await copyFile(stagingPath, target, constants.COPYFILE_EXCL)
        await this.removeStaging(stagingPath)
        return
      }
    }
  }

  async openRead(key: string): Promise<{ stream: Readable; size: number } | null> {
    const path = this.localPath(key)
    try {
      const info = await stat(path)
      if (!info.isFile()) return null
      return { stream: createReadStream(path), size: info.size }
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return null
      throw error
    }
  }

  exists(key: string): Promise<boolean> {
    return pathExists(this.localPath(key))
  }

  async remove(key: string): Promise<void> {
    const path = this.localPath(key)
    try {
      await withFsRetry(() => unlink(path))
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error
    }
    await this.pruneEmptyDirs(dirname(path))
  }

  async removeStaging(path: string): Promise<void> {
    if (!this.isStagingPath(path)) throw new Error('暫存檔不在 staging 目錄內')
    await withFsRetry(() => rm(path, { force: true, recursive: true }))
  }

  async cleanupStaging(maxAgeMs: number): Promise<number> {
    let names: string[]
    try {
      names = await readdir(this.stagingRoot)
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return 0
      throw error
    }
    const threshold = Date.now() - maxAgeMs
    let removed = 0
    for (const name of names) {
      const path = join(this.stagingRoot, name)
      try {
        const info = await stat(path)
        if (info.mtimeMs >= threshold) continue
        await this.removeStaging(path)
        removed += 1
      } catch (error) {
        // 其他程序同時清除時可能已不存在
        if (errorCode(error) !== 'ENOENT') throw error
      }
    }
    return removed
  }

  // 刪除檔案後清掉空的分層目錄（不刪 originals／variants 本身）
  private async pruneEmptyDirs(start: string): Promise<void> {
    const stops = new Set(TOP_LEVEL_DIRS.map((dir) => join(this.root, dir)))
    let current = start
    while (current.startsWith(this.root + sep) && !stops.has(current)) {
      try {
        await rmdir(current)
      } catch {
        // 目錄非空或已被其他操作使用：停止往上清理，不影響刪除結果
        return
      }
      current = dirname(current)
    }
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false
    throw error
  }
}
