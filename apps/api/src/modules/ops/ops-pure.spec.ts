import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { categorizeAudit, visibleCategories } from '../audit/audit-categories'
import { isSafeBackupRelativePath, ManifestError, parseManifest } from './backup-manifest'
import { BackupPathError, defaultBackupName, mediaRelativePath, resolveBackupDir } from './backup-paths'
import { CliArgsError, parseCliOptions } from './cli-args'
import { redactSecrets } from './maintenance-runs.service'
import { isLoopbackHost, parseDatabaseTarget } from './postgres-tools'

const root = resolve('/tmp/ntg-backups')

describe('備份路徑', () => {
  it('只接受 BACKUP_ROOT 底下一層的安全名稱', () => {
    expect(resolveBackupDir(root, 'nightly-1', root)).toEqual({ name: 'nightly-1', absolute: join(root, 'nightly-1') })
    expect(resolveBackupDir(root, join(root, 'a.b_c'), '/elsewhere').name).toBe('a.b_c')
    for (const bad of ['', '..', '../x', 'a/b', '.hidden', 'bad name', join(root, 'a', 'b')]) {
      expect(() => resolveBackupDir(root, bad, root)).toThrow(BackupPathError)
    }
  })

  it('預設名稱以台北時間命名', () => {
    expect(defaultBackupName('backup', new Date('2026-12-08T16:05:09Z'))).toBe('backup-20261209-000509')
  })

  it('storage_key 對應 MEDIA_ROOT 內路徑並拒絕跳脫', () => {
    expect(mediaRelativePath('original', 'originals/ab/x.jpg')).toBe('originals/ab/x.jpg')
    expect(mediaRelativePath('original', 'ab/x.jpg')).toBe('originals/ab/x.jpg')
    expect(mediaRelativePath('variant', 'variants\\ab\\w400.webp')).toBe('variants/ab/w400.webp')
    for (const bad of ['../x', '/abs', 'a/../b', 'a//b', 'a b']) {
      expect(() => mediaRelativePath('original', bad)).toThrow(BackupPathError)
    }
  })
})

describe('manifest', () => {
  const valid = {
    format: 'nantiangong-backup',
    formatVersion: 1,
    runId: 'run-1',
    createdAt: '2026-12-09T00:00:00.000Z',
    app: { name: '@nantiangong/api', version: '1.0.0' },
    schema: { migrations: ['a', 'b'], latestMigration: 'b' },
    database: {
      file: 'database.dump',
      format: 'pg_dump-custom',
      serverVersion: '17.12',
      sourceDatabase: 'nantiangong',
      excludedTableData: ['public.admin_sessions'],
      counts: { appointments: 1 },
    },
    media: { originals: 1, variants: 0, bytes: 3 },
    files: [
      { path: 'database.dump', sha256: 'a'.repeat(64), bytes: 10 },
      { path: 'media/originals/ab/x.jpg', sha256: 'b'.repeat(64), bytes: 3 },
    ],
  }

  it('解析有效 manifest（舊格式缺 missing／mismatched 時預設空陣列）', () => {
    const manifest = parseManifest(JSON.stringify(valid))
    expect(manifest.media).toEqual({ originals: 1, variants: 0, bytes: 3, missing: [], mismatched: [] })
    expect(manifest.files).toHaveLength(2)
  })

  it('拒絕格式錯誤、路徑跳脫、重複、版本不一致', () => {
    const cases: unknown[] = [
      { ...valid, format: 'other' },
      { ...valid, formatVersion: 2 },
      { ...valid, schema: { migrations: ['a'], latestMigration: 'b' } },
      { ...valid, files: [...valid.files, { path: '../evil', sha256: 'c'.repeat(64), bytes: 1 }] },
      { ...valid, files: [...valid.files, { path: 'media/originals/ab/X.jpg', sha256: 'c'.repeat(64), bytes: 1 }] },
      { ...valid, files: [{ path: 'media/originals/ab/x.jpg', sha256: 'b'.repeat(64), bytes: 3 }] },
      { ...valid, files: [{ path: 'database.dump', sha256: 'XYZ', bytes: 10 }] },
      { ...valid, files: [{ path: 'database.dump', sha256: 'a'.repeat(64), bytes: -1 }] },
    ]
    for (const item of cases) expect(() => parseManifest(JSON.stringify(item))).toThrow(ManifestError)
    expect(() => parseManifest('not json')).toThrow(ManifestError)
  })

  it('安全的備份內相對路徑', () => {
    expect(isSafeBackupRelativePath('database.dump')).toBe(true)
    expect(isSafeBackupRelativePath('media/variants/ab/id/w400-x.webp')).toBe(true)
    for (const bad of ['manifest.json', 'media/x', '/database.dump', 'media\\originals\\a', 'media/../x/y', 'media/originals/a b']) {
      expect(isSafeBackupRelativePath(bad)).toBe(false)
    }
  })
})

describe('操作紀錄分類', () => {
  it('敏感類優先，未知歸其他', () => {
    expect(categorizeAudit('admin_user', 'auth.login')).toBe('auth')
    expect(categorizeAudit('admin_user', 'admin_user.disabled')).toBe('account')
    expect(categorizeAudit('admin_user', 'media.updated')).toBe('account')
    expect(categorizeAudit('maintenance_run', 'maintenance.backup_succeeded')).toBe('maintenance')
    expect(categorizeAudit('appointment', 'appointment.exported')).toBe('appointment')
    expect(categorizeAudit('appointment_slot', 'slot.created')).toBe('slot')
    expect(categorizeAudit('booking_service', 'booking_service.updated')).toBe('booking_service')
    expect(categorizeAudit('content_entry', 'content.published')).toBe('content')
    expect(categorizeAudit('media_asset', 'media.trashed')).toBe('media')
    expect(categorizeAudit('mystery', 'mystery.done')).toBe('other')
  })

  it('一般管理員只看可操作的類別', () => {
    expect(visibleCategories('ADMIN')).toEqual(['appointment', 'slot', 'booking_service', 'content', 'media'])
    expect(visibleCategories('SUPERVISOR')).toContain('maintenance')
  })
})

describe('其他工具', () => {
  it('解析指令參數，拒絕未知與缺值', () => {
    expect(parseCliOptions(['--input', 'a', '--confirm-target=db'], ['input', 'confirm-target'])).toEqual({
      input: 'a',
      'confirm-target': 'db',
    })
    expect(() => parseCliOptions(['--shell', 'x'], ['input'])).toThrow(CliArgsError)
    expect(() => parseCliOptions(['--input'], ['input'])).toThrow(CliArgsError)
    expect(() => parseCliOptions(['input'], ['input'])).toThrow(CliArgsError)
    expect(() => parseCliOptions(['--input', 'a', '--input', 'b'], ['input'])).toThrow(CliArgsError)
  })

  it('錯誤訊息遮蔽連線字串', () => {
    expect(redactSecrets('connect postgresql://u:pw@127.0.0.1:55432/db failed')).toBe('connect postgresql://[已遮蔽] failed')
  })

  it('目標連線資訊不保留密碼，判斷本機', () => {
    expect(parseDatabaseTarget('postgresql://user:pw@127.0.0.1:55433/nantiangong_test')).toEqual({
      host: '127.0.0.1',
      port: 55433,
      database: 'nantiangong_test',
      user: 'user',
    })
    expect(isLoopbackHost('localhost')).toBe(true)
    expect(isLoopbackHost('10.0.0.5')).toBe(false)
  })
})
