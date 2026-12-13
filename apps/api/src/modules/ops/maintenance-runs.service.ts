import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { Injectable } from '@nestjs/common'
import { toSkipTake } from '../../common/http/pagination.dto'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../database/prisma.service'
import type { Prisma } from '../../generated/prisma/client'
import type { MaintenanceKind } from '../../generated/prisma/enums'
import { sanitizeAuditChanges } from '../audit/audit-sanitizer'
import { INCOMPLETE_MARKER, MANIFEST_FILE } from './backup-manifest'
import { displayBackupPath } from './backup-paths'
import type { MaintenanceRunDto, MaintenanceRunQueryDto } from './dto/maintenance-run.dto'
import { isMaintenanceLockHeld } from './maintenance-lock'

// 錯誤訊息若含連線字串（postgresql://user:pass@…）一律遮蔽，不寫入紀錄
const CONNECTION_STRING_PATTERN = /\b(postgres(?:ql)?|smtps?):\/\/[^\s'"]+/gi

export function redactSecrets(text: string): string {
  return text.replace(CONNECTION_STRING_PATTERN, '$1://[已遮蔽]').slice(0, 2000)
}

export function errorMessageOf(error: unknown): string {
  if (error instanceof Error) return redactSecrets(error.message)
  return redactSecrets(String(error))
}

// manifest 路徑存成「備份資料夾名稱/manifest.json」（相對 BACKUP_ROOT）
export function manifestPathFor(backupName: string): string {
  return `${backupName}/${MANIFEST_FILE}`
}

// 備份、還原、媒體匯入的執行紀錄：寫入與後台查詢
@Injectable()
export class MaintenanceRunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async start(kind: MaintenanceKind, initiatedBy: string): Promise<string> {
    const run = await this.prisma.maintenanceRun.create({
      data: { kind, status: 'RUNNING', initiatedBy: initiatedBy.slice(0, 200) },
      select: { id: true },
    })
    return run.id
  }

  // 執行中先記下的摘要（例如還原前備份名稱）：程序若被中途結束，後台仍看得到這些資訊
  async note(id: string, result: Record<string, unknown>): Promise<void> {
    await this.prisma.maintenanceRun.updateMany({ where: { id, status: 'RUNNING' }, data: { result: toJson(result) } })
  }

  async succeed(id: string, result: Record<string, unknown>, manifestPath: string | null): Promise<void> {
    await this.prisma.maintenanceRun.update({
      where: { id },
      data: { status: 'SUCCEEDED', finishedAt: new Date(), result: toJson(result), manifestPath },
    })
  }

  async fail(id: string, error: unknown, extra: Record<string, unknown> = {}): Promise<void> {
    await this.prisma.maintenanceRun.update({
      where: { id },
      data: { status: 'FAILED', finishedAt: new Date(), result: toJson({ ...extra, error: errorMessageOf(error) }) },
    })
  }

  async list(query: MaintenanceRunQueryDto): Promise<{ items: MaintenanceRunDto[]; total: number }> {
    const where: Prisma.MaintenanceRunWhereInput = {
      ...(query.kind === undefined ? {} : { kind: query.kind }),
      ...(query.status === undefined ? {} : { status: query.status }),
    }
    const [rows, total, lockHeld] = await Promise.all([
      this.prisma.maintenanceRun.findMany({
        where,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        ...toSkipTake(query),
        include: { initiatedByUser: { select: { id: true, displayName: true } } },
      }),
      this.prisma.maintenanceRun.count({ where }),
      isMaintenanceLockHeld(this.prisma),
    ])
    const items = await Promise.all(
      rows.map(async (row): Promise<MaintenanceRunDto> => {
        const result = asRecord(row.result)
        const backupName = backupNameOf(row.kind, row.manifestPath, result)
        const errorValue = result?.error
        const summary = result === null ? null : omitKey(result, 'error')
        return {
          id: row.id,
          kind: row.kind,
          status: row.status,
          // 備份與還原整段持有維護鎖；紀錄仍為執行中但沒有人持有鎖，代表程序已中斷
          interrupted: row.status === 'RUNNING' && row.kind !== 'MEDIA_IMPORT' && !lockHeld,
          startedAt: row.startedAt.toISOString(),
          finishedAt: row.finishedAt?.toISOString() ?? null,
          durationMs: row.finishedAt === null ? null : row.finishedAt.getTime() - row.startedAt.getTime(),
          backupName,
          backupPath:
            backupName === null
              ? null
              : displayBackupPath(this.config.storage.repoRoot, this.config.storage.backupRoot, backupName),
          usable: row.kind === 'BACKUP' && row.status === 'SUCCEEDED' && backupName !== null && (await this.isUsable(backupName)),
          summary: summary !== null && Object.keys(summary).length > 0 ? summary : null,
          errorMessage: typeof errorValue === 'string' ? errorValue : null,
          initiatedBy: row.initiatedBy,
          initiatedByUser: row.initiatedByUser,
        }
      }),
    )
    return { items, total }
  }

  // 可用備份：manifest 存在、沒有 INCOMPLETE 標記（完整雜湊校驗在還原時進行）
  private async isUsable(backupName: string): Promise<boolean> {
    const dir = join(this.config.storage.backupRoot, backupName)
    if (!(await exists(join(dir, MANIFEST_FILE)))) return false
    return !(await exists(join(dir, INCOMPLETE_MARKER)))
  }
}

// 只有備份與還原對應到 BACKUP_ROOT 底下的資料夾；媒體匯入的 manifestPath 是 CSV 路徑，沒有備份資料夾
function backupNameOf(kind: MaintenanceKind, manifestPath: string | null, result: Record<string, unknown> | null): string | null {
  if (kind === 'MEDIA_IMPORT') return null
  if (manifestPath !== null) {
    const [name] = manifestPath.split('/')
    if (name !== undefined && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(name)) return name
  }
  const fromResult = result?.backupName
  return typeof fromResult === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(fromResult) ? fromResult : null
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch (error) {
    if (error instanceof Error && Reflect.get(error, 'code') === 'ENOENT') return false
    throw error
  }
}

// 結果摘要寫入前與讀出時都剔除敏感鍵
function toJson(value: Record<string, unknown>): Prisma.InputJsonValue {
  return sanitizeAuditChanges(value) ?? {}
}

function asRecord(value: unknown): Record<string, unknown> | null {
  const sanitized = sanitizeAuditChanges(value)
  if (typeof sanitized !== 'object' || sanitized === null || Array.isArray(sanitized)) return null
  return Object.fromEntries(Object.entries(sanitized))
}

function omitKey(record: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key))
}
