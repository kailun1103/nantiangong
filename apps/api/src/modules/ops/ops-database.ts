import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Client, type ClientBase } from 'pg'

// 備份／還原共用的資料庫查詢（以獨立 pg 連線執行，可在匯出快照的交易內使用）

// 備份 manifest 記錄筆數、還原後核對的資料表（表名固定白名單，不接受外部輸入）
export const COUNTED_TABLES = [
  'admin_users',
  'auth_tokens',
  'booking_services',
  'appointment_slots',
  'slot_services',
  'appointments',
  'appointment_slot_holds',
  'appointment_logs',
  'internal_schedules',
  'content_entries',
  'content_revisions',
  'content_media_refs',
  'content_entry_refs',
  'media_assets',
  'media_variants',
  'audit_logs',
  'maintenance_runs',
] as const

// 不匯出資料的資料表：登入 Session（還原後所有登入一律失效）
export const EXCLUDED_TABLE_DATA = ['public.admin_sessions'] as const

export async function openMaintenanceClient(databaseUrl: string, applicationName: string): Promise<Client> {
  const client = new Client({ connectionString: databaseUrl, application_name: applicationName })
  await client.connect()
  return client
}

export async function tableExists(client: ClientBase, table: string): Promise<boolean> {
  const result = await client.query<{ exists: boolean }>('SELECT to_regclass($1) IS NOT NULL AS "exists"', [
    `public.${table}`,
  ])
  return result.rows[0]?.exists === true
}

export async function readTableCounts(client: ClientBase): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const table of COUNTED_TABLES) {
    if (!(await tableExists(client, table))) continue
    // 表名來自上方白名單
    const result = await client.query<{ count: string }>(`SELECT count(*)::text AS count FROM "public"."${table}"`)
    counts[table] = Number(result.rows[0]?.count ?? '0')
  }
  return counts
}

// 已成功套用的 Prisma migrations（依名稱排序）
export async function readAppliedMigrations(client: ClientBase): Promise<string[]> {
  if (!(await tableExists(client, '_prisma_migrations'))) return []
  const result = await client.query<{ name: string }>(
    `SELECT migration_name AS name FROM "public"."_prisma_migrations"
     WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
     ORDER BY migration_name`,
  )
  return [...new Set(result.rows.map((row) => row.name))]
}

export async function readServerVersion(client: ClientBase): Promise<string> {
  const result = await client.query<{ server_version: string }>('SHOW server_version')
  return result.rows[0]?.server_version ?? 'unknown'
}

// 程式碼內的 migrations（apps/api/prisma/migrations/<名稱>/migration.sql）
export async function listCodeMigrations(repoRoot: string): Promise<string[]> {
  const dir = join(repoRoot, 'apps', 'api', 'prisma', 'migrations')
  const entries = await readdir(dir, { withFileTypes: true })
  const names: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    try {
      if ((await stat(join(dir, entry.name, 'migration.sql'))).isFile()) names.push(entry.name)
    } catch (error) {
      if (error instanceof Error && Reflect.get(error, 'code') === 'ENOENT') continue
      throw error
    }
  }
  return names.sort()
}

export interface AppInfo {
  name: string
  version: string
}

export async function readAppInfo(repoRoot: string): Promise<AppInfo> {
  const parsed: unknown = JSON.parse(await readFile(join(repoRoot, 'apps', 'api', 'package.json'), 'utf8'))
  if (typeof parsed !== 'object' || parsed === null) throw new Error('apps/api/package.json 格式錯誤')
  const name = Reflect.get(parsed, 'name')
  const version = Reflect.get(parsed, 'version')
  if (typeof name !== 'string' || typeof version !== 'string') throw new Error('apps/api/package.json 缺少 name／version')
  return { name, version }
}

export interface MediaInventory {
  originals: Array<{ id: string; storageKey: string; sha256: string }>
  variants: Array<{ mediaId: string; variant: string; storageKey: string }>
}

export async function readMediaInventory(client: ClientBase): Promise<MediaInventory> {
  if (!(await tableExists(client, 'media_assets'))) return { originals: [], variants: [] }
  const originals = await client.query<{ id: string; storage_key: string; sha256: string }>(
    'SELECT id::text AS id, storage_key, sha256 FROM "public"."media_assets" ORDER BY storage_key',
  )
  const variants = (await tableExists(client, 'media_variants'))
    ? await client.query<{ media_id: string; variant: string; storage_key: string }>(
        'SELECT media_id::text AS media_id, variant, storage_key FROM "public"."media_variants" ORDER BY storage_key',
      )
    : { rows: [] }
  return {
    originals: originals.rows.map((row) => ({ id: row.id, storageKey: row.storage_key, sha256: row.sha256 })),
    variants: variants.rows.map((row) => ({ mediaId: row.media_id, variant: row.variant, storageKey: row.storage_key })),
  }
}
