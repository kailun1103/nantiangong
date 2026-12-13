import { mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import type { Pool } from 'pg'
import { repoRoot } from '../e2e/support/env.ts'
import { getOk, isRecord, readPath } from './http.ts'
import {
  assertLoadTarget,
  buildLoadEnvironment,
  CAPACITY_RATE_LIMIT,
  CAPACITY_RATE_LIMIT_ENV,
  DEFAULT_PUBLIC_LIMIT,
  DEFAULT_PUBLIC_TTL_SECONDS,
  DEFAULT_RATE_LIMIT_ENV,
  estimateSeconds,
  LoadSetupError,
  parseLoadOptions,
  SCENARIO_NAMES,
  USAGE,
  type LoadEnvironment,
  type LoadOptions,
  type ScenarioId,
} from './options.ts'
import {
  killAllSync,
  startNodeProcess,
  stopAll,
  stopProcess,
  waitForHttp,
  waitForPortFree,
  assertPortFree,
  type ManagedProcess,
} from './processes.ts'
import { formatChecks, formatTerminalTable, writeReportFiles, type CheckResult, type ResultRow } from './report.ts'
import {
  checkSystemHealthy,
  pageSpec,
  runBookingBurst,
  runProtectionDirect,
  runProtectionTunnel,
  runThroughput,
  slotSpec,
  type ScenarioOutcome,
} from './scenarios.ts'
import { createFixtures, openDatabase, prepareDatabase, type LoadFixtures } from './setup.ts'

/*
 * 壓力測試入口：npm run test:load（= infra:test:up 後執行 node tests/load/run.ts）
 *
 * 1. 在獨立環境準備資料：DB nantiangong_load（測試 PostgreSQL 127.0.0.1:55433）、API 3400、web 5400，
 *    storage-test/e2e/nantiangong_load。port 已被占用就直接停止，不沿用、也不停止別人的伺服器。
 * 2. 容量測試：API 的頻率上限調高到不會干擾，跑情境 A（瀏覽官網）、B（查詢時段）、C（同時預約）。
 * 3. 保護測試：API 以預設上限重新啟動，跑情境 P；再把 web 改成通道模式（TRUST_TUNNEL_PROXY=true）驗證每位訪客各自計算。
 * 4. 結束（含出錯與 Ctrl+C）時只停掉自己啟動的程序，確認 port 已釋放；結果印成表格並寫成 JSON、Markdown。
 * 參數見 options.ts 的 USAGE（npm run test:load -- --help）。
 * 本檔由 Node 直接去除型別執行，只能使用可擦除的 TypeScript 語法。
 */

const log = (message: string): void => console.log(`[load] ${message}`)

function fail(message: string): never {
  console.error(`\n[load] ${message}\n`)
  process.exit(1)
}

let options: LoadOptions
let environment: LoadEnvironment
try {
  const parsed = parseLoadOptions(process.argv.slice(2), process.env, repoRoot)
  if (parsed === 'help') {
    console.log(USAGE)
    process.exit(0)
  }
  options = parsed
  environment = buildLoadEnvironment()
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}

// ── 結束時一定停掉自己啟動的程序 ─────────────────────────────

let interrupted = false
async function onSignal(signal: NodeJS.Signals): Promise<void> {
  if (interrupted) {
    killAllSync()
    process.exit(130)
  }
  interrupted = true
  console.log(`\n[load] 收到 ${signal}，停止測試並關閉壓測啟動的伺服器…`)
  await Promise.race([stopAll(), delay(10_000)])
  killAllSync()
  process.exit(130)
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, (received) => void onSignal(received))
process.on('exit', () => killAllSync())

// ── 伺服器 ───────────────────────────────────────────────

const startedAt = new Date()
const stamp = formatStamp(startedAt)
const logsDir = path.join(options.resultsDir, 'logs')
mkdirSync(logsDir, { recursive: true })
const apiLog = path.join(logsDir, `${stamp}-api.log`)
const webLog = path.join(logsDir, `${stamp}-web.log`)
const setupLog = path.join(logsDir, `${stamp}-setup.log`)
/** 這次執行實際啟動過伺服器的 port；結束時只檢查這些 port 是否已釋放 */
const startedPorts = new Set<number>()

function childEnv(extra: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  // 根 .env 會被 API 與 web 載入但不覆寫已存在的變數；這裡明確給出所有會影響結果的值
  return { ...process.env, ...environment.serverEnv, ...extra }
}

async function startApi(rateLimitEnv: Readonly<Record<string, string>>): Promise<ManagedProcess> {
  startedPorts.add(environment.apiPort)
  const api = startNodeProcess('API', ['scripts/start.mjs'], {
    cwd: path.join(environment.repoRoot, 'apps', 'api'),
    env: childEnv(rateLimitEnv),
    logFile: apiLog,
  })
  const ready = assertLoadTarget(`${environment.apiOrigin}/api/v1/health/ready`, environment)
  await waitForHttp(ready.href, api, (status) => status === 200, 90_000)
  return api
}

async function startWeb(trustTunnelProxy: boolean): Promise<ManagedProcess> {
  startedPorts.add(environment.webPort)
  const web = startNodeProcess('web', ['--disable-warning=ExperimentalWarning', 'server.ts'], {
    cwd: path.join(environment.repoRoot, 'apps', 'web'),
    env: childEnv({ TRUST_TUNNEL_PROXY: String(trustTunnelProxy), WEB_BUILD_DIR: process.env.WEB_BUILD_DIR ?? 'build' }),
    logFile: webLog,
  })
  const probe = assertLoadTarget(`${environment.webTarget}/robots.txt`, environment)
  await waitForHttp(probe.href, web, (status) => status < 500, 60_000)
  return web
}

async function restart(managed: ManagedProcess, port: number, start: () => Promise<ManagedProcess>): Promise<ManagedProcess> {
  await stopProcess(managed)
  if (!(await waitForPortFree(port))) throw new LoadSetupError(`停止 ${managed.name} 後 port ${port} 仍被占用`)
  return start()
}

/** 公開 API 看得到可預約的服務與壓測時段（名額完整、在預約窗口內） */
async function verifyFixtures(fixtures: LoadFixtures): Promise<void> {
  const services = readPath(await getOk(environment, `${environment.webTarget}/api/v1/public/services`, '公開服務清單'), 'data')
  for (const service of fixtures.services) {
    const item: unknown = Array.isArray(services) ? services.find((entry) => isRecord(entry) && entry.slug === service.slug) : undefined
    if (readPath(item, 'booking.serviceId') !== service.serviceId || readPath(item, 'booking.enabled') !== true) {
      throw new LoadSetupError(`公開服務清單中 ${service.slug} 不可預約：${JSON.stringify(item)}`)
    }
  }
  const slotsBody = await getOk(
    environment,
    `${environment.webTarget}/api/v1/slots?serviceId=${encodeURIComponent(fixtures.bookingService.serviceId)}`,
    '公開時段 API',
  )
  const slots = readPath(slotsBody, 'data.slots')
  for (const slot of [...fixtures.bookingSlots, fixtures.protectionSlot]) {
    const item: unknown = Array.isArray(slots) ? slots.find((entry) => isRecord(entry) && entry.id === slot.id) : undefined
    if (readPath(item, 'remaining') !== slot.capacity || readPath(item, 'status') !== 'AVAILABLE') {
      throw new LoadSetupError(`公開時段 API 中壓測時段 ${slot.label} 不可預約：${JSON.stringify(item)}`)
    }
  }
  const count = Array.isArray(slots) ? slots.length : 0
  log(`資料確認：${fixtures.services.length} 個服務開放預約，${fixtures.bookingService.slug} 有 ${count} 個公開時段`)
}

// ── 主流程 ───────────────────────────────────────────────

const rows: ResultRow[] = []
const checks: CheckResult[] = []
const details: Record<string, unknown> = {}
let failure: string | undefined
let db: Pool | undefined
let fixtures: LoadFixtures | undefined
let lastScenario: ScenarioId = 'A'
const clock = performance.now()

function collect(outcome: ScenarioOutcome): void {
  rows.push(...outcome.rows)
  checks.push(...outcome.checks)
  Object.assign(details, outcome.details)
}

const selected = [...options.scenarios].map((id) => `${id} ${SCENARIO_NAMES[id]}`).join('、')
log(`情境：${selected}；A、B 連線數 ${options.levels.join('、')}，每段 ${options.durationSeconds} 秒`)
log(`預估約 ${Math.ceil(estimateSeconds(options) / 60)} 分鐘；目標 web ${environment.webTarget}、API ${environment.apiOrigin}`)
if (estimateSeconds(options) > 300) log('提醒：目前參數預估超過 5 分鐘')
log('提醒：同一台電腦有其他程式在跑時，量到的數字會偏低，只能當參考')

try {
  await assertPortFree(environment.apiPort, '壓測 API')
  await assertPortFree(environment.webPort, '壓測 web')
  await prepareDatabase(environment, setupLog, log)
  db = openDatabase(environment)
  fixtures = await createFixtures(db, options.bookingCapacities)

  let api: ManagedProcess | undefined
  let web: ManagedProcess | undefined
  const capacityScenarios = (['A', 'B', 'C'] as const).filter((id) => options.scenarios.has(id))

  if (capacityScenarios.length > 0) {
    log(`容量測試：啟動 API（頻率上限暫時調高到 ${CAPACITY_RATE_LIMIT.toLocaleString('en-US')} 次）與 web`)
    api = await startApi(CAPACITY_RATE_LIMIT_ENV)
    web = await startWeb(false)
    await verifyFixtures(fixtures)
    if (options.scenarios.has('A')) {
      lastScenario = 'A'
      collect(await runThroughput(environment, pageSpec(fixtures), options, log))
    }
    if (options.scenarios.has('B')) {
      lastScenario = 'B'
      collect(await runThroughput(environment, slotSpec(fixtures), options, log))
    }
    if (options.scenarios.has('C')) {
      lastScenario = 'C'
      collect(await runBookingBurst(environment, db, fixtures, options.bookingRequests, log))
    }
  }

  if (options.scenarios.has('P')) {
    lastScenario = 'P'
    log(`保護測試：以預設上限啟動 API（每個來源每個表單 ${DEFAULT_PUBLIC_TTL_SECONDS} 秒內 ${DEFAULT_PUBLIC_LIMIT} 次）`)
    // 限流計數在 API 記憶體內，重新啟動才能換成預設上限並從零開始計算；結束時由 stopAll 一併停止
    if (api === undefined) await startApi(DEFAULT_RATE_LIMIT_ENV)
    else await restart(api, environment.apiPort, () => startApi(DEFAULT_RATE_LIMIT_ENV))
    web ??= await startWeb(false)
    if (capacityScenarios.length === 0) await verifyFixtures(fixtures)
    collect(await runProtectionDirect(environment, db, fixtures, options.protectionRequests, log))
    log('改以通道模式（TRUST_TUNNEL_PROXY=true，正式展示經 ngrok 時的設定）重新啟動 web')
    web = await restart(web, environment.webPort, () => startWeb(true))
    collect(await runProtectionTunnel(environment, fixtures, log))
  }

  checks.push(await checkSystemHealthy(environment, fixtures, lastScenario))
} catch (error) {
  // 設定或前置條件錯誤只印訊息；非預期錯誤保留 stack 方便排查
  if (error instanceof LoadSetupError) failure = error.message
  else if (error instanceof Error) failure = error.stack ?? error.message
  else failure = String(error)
  console.error(`\n[load] 測試中途失敗：${failure}\n`)
} finally {
  log('關閉壓測啟動的伺服器')
  await stopAll()
  await db?.end()
  if (startedPorts.size > 0) {
    const released = await Promise.all([...startedPorts].map(async (port) => ({ port, free: await waitForPortFree(port) })))
    checks.push({
      scenario: '環境',
      name: '結束後壓測 port 已釋放',
      passed: released.every((item) => item.free),
      detail: released.map((item) => `${item.port}：${item.free ? '已釋放' : '仍被占用'}`).join('；'),
    })
  }
}

// ── 輸出 ────────────────────────────────────────────────

const finishedAt = new Date()
const report = {
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  elapsedSeconds: (performance.now() - clock) / 1000,
  environment: {
    Node: process.version,
    平台: `${os.type()} ${os.release()} ${os.arch()}`,
    CPU: `${os.cpus()[0]?.model.trim() ?? '未知'} × ${os.cpus().length}`,
    記憶體: `${(os.totalmem() / 1024 ** 3).toFixed(1)} GB`,
    資料庫: environment.databaseName,
    web: environment.webTarget,
    API: environment.apiOrigin,
    官網網址: environment.appOrigin,
    容量測試的頻率上限: CAPACITY_RATE_LIMIT,
    保護測試的頻率上限: `${DEFAULT_PUBLIC_LIMIT} 次／${DEFAULT_PUBLIC_TTL_SECONDS} 秒（每個來源 IP、每個表單）`,
    伺服器log: logsDir,
  },
  options: {
    情境: [...options.scenarios],
    同時連線數: options.levels,
    每段秒數: options.durationSeconds,
    暖機秒數: options.warmupSeconds,
    C預約數: options.bookingRequests,
    C時段名額: options.bookingCapacities,
    P預約數: options.protectionRequests,
  },
  rows,
  checks,
  details,
  ...(failure === undefined ? {} : { failure }),
}

console.log('')
if (rows.length > 0) console.log(formatTerminalTable(rows))
console.log('')
console.log(formatChecks(checks))
let files: { json: string; markdown: string } | undefined
try {
  files = writeReportFiles(report, options.resultsDir, stamp)
} catch (error) {
  console.error(`[load] 無法寫入結果檔：${error instanceof Error ? error.message : String(error)}`)
}
const failedChecks = checks.filter((check) => !check.passed).length
console.log('')
if (files !== undefined) log(`結果：${files.json}\n[load]       ${files.markdown}`)
log(
  failure === undefined && failedChecks === 0
    ? `完成：${checks.length} 項檢查全部通過（${report.elapsedSeconds.toFixed(0)} 秒）`
    : `未通過：${[failure === undefined ? '' : '中途失敗', failedChecks === 0 ? '' : `${failedChecks} 項檢查失敗`].filter(Boolean).join('；')}`,
)
process.exit(failure === undefined && failedChecks === 0 ? 0 : 1)

function formatStamp(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
}
