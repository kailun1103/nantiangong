import { type ChildProcess, spawn } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import { once } from 'node:events'
import type { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

// 透過 Compose 的 PostgreSQL 容器執行 pg_dump／pg_restore／psql（本機不需要安裝 pg 工具）。
// 一律以參數陣列呼叫程序（shell: false），不把路徑或帳密拼成 shell 字串；
// 容器內以 Unix socket 連線（官方映像 local trust），不傳遞密碼。

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export interface DatabaseTarget {
  host: string
  port: number
  database: string
  user: string
}

export interface PostgresContainer {
  // docker 容器名稱，例如 nantiangong-postgres-test-1
  containerName: string
  // Compose 服務名稱，例如 postgres-test
  service: string
}

export class PostgresToolError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'PostgresToolError'
  }
}

// 解析連線字串（不保留密碼）
export function parseDatabaseTarget(databaseUrl: string): DatabaseTarget {
  const url = new URL(databaseUrl)
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (database === '') throw new PostgresToolError('DATABASE_URL 缺少資料庫名稱')
  return {
    host: url.hostname,
    port: url.port === '' ? 5432 : Number(url.port),
    database,
    user: decodeURIComponent(url.username) || 'postgres',
  }
}

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.toLowerCase())
}

// 顯示用：主機:port/資料庫（不含帳密）
export function describeTarget(target: DatabaseTarget): string {
  return `${target.host}:${target.port}/${target.database}`
}

interface ComposePublisher {
  PublishedPort?: unknown
  TargetPort?: unknown
}

interface ComposePsEntry {
  Name?: unknown
  Service?: unknown
  State?: unknown
  Publishers?: unknown
}

// 找出發布該 port 的 Compose PostgreSQL 容器；目標必須是本機（loopback）
export async function resolvePostgresContainer(target: DatabaseTarget, projectDir: string): Promise<PostgresContainer> {
  if (!isLoopbackHost(target.host)) {
    throw new PostgresToolError(`目標資料庫主機 ${target.host} 不是本機；備份／還原只支援本機 Compose 的 PostgreSQL`)
  }
  const output = await runCapture('docker', ['compose', '--project-directory', projectDir, 'ps', '--format', 'json'], {
    cwd: projectDir,
  })
  const entries = parseComposePs(output)
  for (const entry of entries) {
    if (entry.State !== 'running' || typeof entry.Name !== 'string' || typeof entry.Service !== 'string') continue
    const publishers = Array.isArray(entry.Publishers) ? entry.Publishers : []
    const match = publishers.some(
      (publisher: ComposePublisher) => publisher.PublishedPort === target.port && publisher.TargetPort === 5432,
    )
    if (match) return { containerName: entry.Name, service: entry.Service }
  }
  throw new PostgresToolError(
    `找不到發布 port ${target.port} 的執行中 PostgreSQL 容器；請先啟動 Compose（npm run infra:up 或 infra:test:up）`,
  )
}

// docker compose ps --format json 依版本輸出 NDJSON 或 JSON 陣列
function parseComposePs(output: string): ComposePsEntry[] {
  const trimmed = output.trim()
  if (trimmed === '') return []
  const parseOne = (text: string): ComposePsEntry[] => {
    const parsed: unknown = JSON.parse(text)
    if (Array.isArray(parsed)) return parsed.filter(isObject)
    return isObject(parsed) ? [parsed] : []
  }
  if (trimmed.startsWith('[')) return parseOne(trimmed)
  return trimmed
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .flatMap((line) => parseOne(line))
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export interface DumpOptions {
  // pg_export_snapshot() 取得的快照 ID，讓 dump 與媒體清單一致
  snapshot?: string
  // 不匯出資料（只保留結構）的資料表，例如 admin_sessions
  excludeTableData?: readonly string[]
}

// pg_dump（custom format）寫到主機檔案；pg_dump 本身在單一交易內取得一致快照
export async function dumpDatabase(
  container: PostgresContainer,
  target: DatabaseTarget,
  outputFile: string,
  options: DumpOptions = {},
): Promise<void> {
  const args = [
    'exec',
    '-i',
    container.containerName,
    'pg_dump',
    '--username',
    target.user,
    '--dbname',
    target.database,
    '--format',
    'custom',
    '--no-owner',
    '--no-acl',
  ]
  if (options.snapshot !== undefined) args.push('--snapshot', options.snapshot)
  for (const table of options.excludeTableData ?? []) args.push(`--exclude-table-data=${table}`)
  const child = spawnTool(args)
  const stderr = collect(child.stderr)
  const [code] = await Promise.all([exitCode(child), pipeline(child.stdout, createWriteStream(outputFile, { flags: 'wx' }))])
  if (code !== 0) throw new PostgresToolError(`pg_dump 失敗（結束碼 ${code}）：${stderr.text().trim()}`)
}

// 以 pg_restore --list 確認 dump 檔可被讀取（格式完整）；回傳目錄項目數。
// pg_restore --list 只讀開頭的目錄就結束，dump 較大時其餘內容會寫不進去（EPIPE／EOF）；
// 這不是錯誤，結果以結束碼判斷（檔案內容另由 manifest 的 SHA-256 校驗）
export async function listDumpEntries(container: PostgresContainer, dumpFile: string): Promise<number> {
  const child = spawnTool(['exec', '-i', container.containerName, 'pg_restore', '--list'])
  const stdout = collect(child.stdout)
  const stderr = collect(child.stderr)
  child.stdin.on('error', () => undefined)
  const [code] = await Promise.all([exitCode(child), pipeline(createReadStream(dumpFile), child.stdin).catch(() => undefined)])
  if (code !== 0) throw new PostgresToolError(`dump 檔無法讀取（pg_restore --list 結束碼 ${code}）：${stderr.text().trim()}`)
  return stdout
    .text()
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '' && !line.startsWith(';')).length
}

export interface RestoreScript {
  // 還原前執行（同一交易內），例如 DROP SCHEMA
  before: string
  // 還原後執行（同一交易內），例如撤銷 session、token
  after: string
}

// 交易提交後才輸出的確認行；psql 輸出沒有這一行就不算還原成功
const COMMIT_CONFIRMATION = 'NTG_RESTORE_COMMITTED'

// 把 dump 轉成 SQL（pg_restore -f -）後，與前後置 SQL 一起放在同一個交易內交給 psql 執行。
// 交易由這裡明確送出 BEGIN，確認 pg_restore 完整轉換成功後才送出 COMMIT：
// - 任何一步失敗，交易回復，目標資料庫保持原狀；
// - 還原程式在匯入途中被結束（關閉視窗、工作管理員結束、當機），psql 讀到輸入結尾卻沒有 COMMIT，
//   伺服器同樣回復整個交易。（不用 psql --single-transaction：它在輸入結尾會自動 COMMIT，
//   程式中途被結束時會把只匯入一半的資料提交出去。）
// psql 在上述情況仍可能以結束碼 0 結束，所以必須在輸出中看到提交確認行才算成功。
// 回傳 psql 輸出中以 NTG_ 開頭的統計行（不含確認行）
export async function restoreDatabase(
  container: PostgresContainer,
  target: DatabaseTarget,
  dumpFile: string,
  script: RestoreScript,
): Promise<string[]> {
  const psql = spawnTool([
    'exec',
    '-i',
    container.containerName,
    'psql',
    '--username',
    target.user,
    '--dbname',
    target.database,
    '--no-psqlrc',
    '--quiet',
    '--tuples-only',
    '--no-align',
    '--set',
    'ON_ERROR_STOP=1',
  ])
  const converter = spawnTool(['exec', '-i', container.containerName, 'pg_restore', '--file', '-', '--no-owner', '--no-acl'])
  const psqlOut = collect(psql.stdout)
  const psqlErr = collect(psql.stderr)
  const converterErr = collect(converter.stderr)
  // psql 因 SQL 錯誤提早結束時，寫入 stdin 會得到 EPIPE；失敗原因以結束碼與 stderr 回報
  psql.stdin.on('error', () => undefined)
  converter.stdin.on('error', () => undefined)

  const converterDone = exitCode(converter)
  const feed = (async () => {
    try {
      await write(psql.stdin, `BEGIN;\n${script.before}\n`)
      await pipeline(converter.stdout, psql.stdin, { end: false })
      // pg_restore 完整轉換成功才提交；否則直接結束輸入，交易隨之回復
      if ((await converterDone) === 0) {
        await write(psql.stdin, `\n${script.after}\nCOMMIT;\nSELECT '${COMMIT_CONFIRMATION}';\n`)
      }
    } finally {
      psql.stdin.end()
    }
  })()
  // psql 提早失敗時 stdin 會被關閉；以結束碼與提交確認判斷，寫入錯誤不另外拋出
  feed.catch(() => undefined)

  const [converterCode, psqlCode] = await Promise.all([
    converterDone,
    exitCode(psql),
    pipeline(createReadStream(dumpFile), converter.stdin).catch(() => undefined),
  ])
  const lines = psqlOut
    .text()
    .split(/\r?\n/)
    .map((line) => line.trim())
  const problems: string[] = []
  if (converterCode !== 0) problems.push(`pg_restore 轉換失敗（結束碼 ${converterCode}）：${converterErr.text().trim()}`)
  if (psqlCode !== 0) problems.push(`psql 結束碼 ${psqlCode}：${psqlErr.text().trim()}`)
  if (problems.length === 0 && !lines.includes(COMMIT_CONFIRMATION)) problems.push('沒有收到交易提交的確認')
  if (problems.length > 0) {
    throw new PostgresToolError(`還原交易失敗並已回復，目標資料庫維持原狀：${problems.join('；')}`)
  }
  return lines.filter((line) => line.startsWith('NTG_') && line !== COMMIT_CONFIRMATION)
}

function spawnTool(args: string[]) {
  return spawn('docker', args, { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
}

async function exitCode(child: ChildProcess): Promise<number> {
  const [code, signal] = await Promise.race([
    once(child, 'close'),
    once(child, 'error').then(([error]) => {
      throw new PostgresToolError(`無法執行 docker：${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      })
    }),
  ])
  if (typeof code === 'number') return code
  return signal === null ? 1 : 128
}

async function write(stream: Writable, text: string): Promise<void> {
  if (!stream.write(text)) await once(stream, 'drain')
}

function collect(stream: Readable): { text: () => string } {
  const chunks: Buffer[] = []
  stream.on('data', (chunk: Buffer) => chunks.push(chunk))
  return { text: () => Buffer.concat(chunks).toString('utf8') }
}

async function runCapture(command: string, args: string[], options: { cwd: string }): Promise<string> {
  const child = spawn(command, args, { cwd: options.cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const stdout = collect(child.stdout)
  const stderr = collect(child.stderr)
  const code = await exitCode(child)
  if (code !== 0) throw new PostgresToolError(`${command} ${args[0] ?? ''} 失敗：${stderr.text().trim()}`)
  return stdout.text()
}
