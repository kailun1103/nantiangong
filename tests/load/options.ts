import path from 'node:path'
import { parseArgs } from 'node:util'
import { getE2EEnvironment, type E2EEnvironment } from '../e2e/support/env.ts'

/*
 * 壓力測試的參數與隔離環境。
 * 環境沿用 E2E 的 env.ts（同一組必要環境變數、storage-test/e2e/<DB 名>），只把 DB 名稱與 port 換成壓測專用值。
 * 本檔由 Node 直接去除型別執行，只能使用可擦除的 TypeScript 語法。
 */

export const SCENARIO_IDS = ['A', 'B', 'C', 'P'] as const
export type ScenarioId = (typeof SCENARIO_IDS)[number]

export const SCENARIO_NAMES: Readonly<Record<ScenarioId, string>> = {
  A: '瀏覽官網',
  B: '查詢可預約時段',
  C: '同時送出預約',
  P: '頻率限制保護',
}

/** 前置條件或設定錯誤；run.ts 只印訊息、不印 stack */
export class LoadSetupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LoadSetupError'
  }
}

// ── 頻率限制 ─────────────────────────────────────────────

/** apps/api/src/config/app-config.ts 的預設值（保護測試用這組，並明確傳給 API，避免根 .env 的值蓋過） */
export const DEFAULT_PUBLIC_LIMIT = 20
export const DEFAULT_PUBLIC_TTL_SECONDS = 600
export const DEFAULT_LOGIN_LIMIT = 10
export const DEFAULT_LOGIN_TTL_SECONDS = 300

export const DEFAULT_RATE_LIMIT_ENV: Readonly<Record<string, string>> = {
  RATE_LIMIT_PUBLIC_LIMIT: String(DEFAULT_PUBLIC_LIMIT),
  RATE_LIMIT_PUBLIC_TTL_SECONDS: String(DEFAULT_PUBLIC_TTL_SECONDS),
  RATE_LIMIT_LOGIN_LIMIT: String(DEFAULT_LOGIN_LIMIT),
  RATE_LIMIT_LOGIN_TTL_SECONDS: String(DEFAULT_LOGIN_TTL_SECONDS),
}

/** 容量測試：上限調到不會干擾的高數值，量系統本身 */
export const CAPACITY_RATE_LIMIT = 1_000_000
export const CAPACITY_RATE_LIMIT_ENV: Readonly<Record<string, string>> = {
  RATE_LIMIT_PUBLIC_LIMIT: String(CAPACITY_RATE_LIMIT),
  RATE_LIMIT_PUBLIC_TTL_SECONDS: String(DEFAULT_PUBLIC_TTL_SECONDS),
  RATE_LIMIT_LOGIN_LIMIT: String(CAPACITY_RATE_LIMIT),
  RATE_LIMIT_LOGIN_TTL_SECONDS: String(DEFAULT_LOGIN_TTL_SECONDS),
}

// ── 參數 ────────────────────────────────────────────────

export interface LoadOptions {
  /** 情境 A、B 依序跑的同時連線數 */
  readonly levels: readonly number[]
  /** 情境 A、B 每一段的秒數 */
  readonly durationSeconds: number
  /** 情境 A、B 正式量測前的暖機秒數（不列入結果） */
  readonly warmupSeconds: number
  /** 情境 C 同時送出的預約數 */
  readonly bookingRequests: number
  /** 情境 C 的時段名額（一個數字一個時段） */
  readonly bookingCapacities: readonly number[]
  /** 情境 P 同一來源短時間送出的預約數（必須超過預設上限） */
  readonly protectionRequests: number
  readonly scenarios: ReadonlySet<ScenarioId>
  /** JSON、Markdown 與伺服器 log 的輸出資料夾 */
  readonly resultsDir: string
}

export const USAGE = `用法：npm run test:load [-- 參數]
      node --disable-warning=ExperimentalWarning tests/load/run.ts [參數]

參數（也可用環境變數，參數優先）：
  --connections <清單>         A、B 的同時連線數，逗號分隔          LOAD_CONNECTIONS（10,50,100）
  --duration <秒>              A、B 每段量測秒數                    LOAD_DURATION（15）
  --warmup <秒>                A、B 量測前暖機秒數，0 表示不暖機     LOAD_WARMUP（2）
  --booking-requests <數量>    C 同時送出的預約數                   LOAD_BOOKING_REQUESTS（200）
  --booking-capacities <清單>  C 的時段名額，一個數字一個時段        LOAD_BOOKING_CAPACITIES（3,5,7）
  --protection-requests <數量> P 同一來源同時送出的預約數（>20）     LOAD_PROTECTION_REQUESTS（100）
  --scenarios <清單>           要跑的情境，例如 A,B                 LOAD_SCENARIOS（A,B,C,P）
  --out <資料夾>               結果輸出位置                         LOAD_RESULTS_DIR（test-results/load）
  --help                       顯示這段說明

隔離環境（一般不需要改）：LOAD_DB_NAME（nantiangong_load）、LOAD_API_PORT（3400）、LOAD_WEB_PORT（5400）`

const DEFAULTS = {
  levels: [10, 50, 100],
  durationSeconds: 15,
  warmupSeconds: 2,
  bookingRequests: 200,
  bookingCapacities: [3, 5, 7],
  protectionRequests: 100,
}

export function parseLoadOptions(argv: readonly string[], env: NodeJS.ProcessEnv, repoRoot: string): LoadOptions | 'help' {
  let parsed: ReturnType<typeof parseCli>
  try {
    parsed = parseCli(argv)
  } catch (error) {
    throw new LoadSetupError(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`)
  }
  if (parsed.help === true) return 'help'

  const pick = (flag: string | undefined, name: string): string | undefined => {
    const value = flag ?? env[name]
    const trimmed = value?.trim()
    return trimmed ? trimmed : undefined
  }

  const levels = readIntList(pick(parsed.connections, 'LOAD_CONNECTIONS'), '同時連線數', DEFAULTS.levels, 1, 2000)
  const durationSeconds = readInt(pick(parsed.duration, 'LOAD_DURATION'), '每段秒數', DEFAULTS.durationSeconds, 1, 600)
  const warmupSeconds = readInt(pick(parsed.warmup, 'LOAD_WARMUP'), '暖機秒數', DEFAULTS.warmupSeconds, 0, 60)
  const bookingRequests = readInt(pick(parsed['booking-requests'], 'LOAD_BOOKING_REQUESTS'), 'C 預約數', DEFAULTS.bookingRequests, 1, 5000)
  const bookingCapacities = readIntList(
    pick(parsed['booking-capacities'], 'LOAD_BOOKING_CAPACITIES'),
    'C 時段名額',
    DEFAULTS.bookingCapacities,
    1,
    1000,
  )
  if (bookingCapacities.length > 12) throw new LoadSetupError('C 時段名額最多 12 個時段')
  const protectionRequests = readInt(
    pick(parsed['protection-requests'], 'LOAD_PROTECTION_REQUESTS'),
    'P 預約數',
    DEFAULTS.protectionRequests,
    DEFAULT_PUBLIC_LIMIT + 1,
    5000,
  )
  const scenarios = readScenarios(pick(parsed.scenarios, 'LOAD_SCENARIOS'))
  const out = pick(parsed.out, 'LOAD_RESULTS_DIR')
  const resultsDir = out ? path.resolve(out) : path.join(repoRoot, 'test-results', 'load')

  return { levels, durationSeconds, warmupSeconds, bookingRequests, bookingCapacities, protectionRequests, scenarios, resultsDir }
}

function parseCli(argv: readonly string[]) {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      connections: { type: 'string' },
      duration: { type: 'string' },
      warmup: { type: 'string' },
      'booking-requests': { type: 'string' },
      'booking-capacities': { type: 'string' },
      'protection-requests': { type: 'string' },
      scenarios: { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  return values
}

function readInt(raw: string | undefined, label: string, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new LoadSetupError(`${label}必須是 ${min}–${max} 的整數，目前為「${raw}」`)
  }
  return value
}

function readIntList(raw: string | undefined, label: string, fallback: readonly number[], min: number, max: number): number[] {
  if (raw === undefined) return [...fallback]
  const items = raw.split(',').map((item) => item.trim())
  if (items.length === 0 || items.some((item) => item === '')) throw new LoadSetupError(`${label}格式錯誤：「${raw}」`)
  return items.map((item) => readInt(item, label, 0, min, max))
}

function readScenarios(raw: string | undefined): Set<ScenarioId> {
  if (raw === undefined) return new Set(SCENARIO_IDS)
  const selected = new Set<ScenarioId>()
  for (const item of raw.split(',')) {
    const id = SCENARIO_IDS.find((candidate) => candidate === item.trim().toUpperCase())
    if (id === undefined) throw new LoadSetupError(`情境只能是 ${SCENARIO_IDS.join('、')}，目前為「${raw}」`)
    selected.add(id)
  }
  return selected
}

/** 粗估執行時間（秒）：環境準備約 60 秒，A、B 各段加上暖機，C、P 各約 15 秒 */
export function estimateSeconds(options: LoadOptions): number {
  const perThroughput = options.levels.length * options.durationSeconds + options.warmupSeconds + options.levels.length
  let total = 60
  if (options.scenarios.has('A')) total += perThroughput
  if (options.scenarios.has('B')) total += perThroughput
  if (options.scenarios.has('C')) total += 15
  if (options.scenarios.has('P')) total += 15
  return total
}

// ── 隔離環境 ─────────────────────────────────────────────

const DEFAULT_DB_NAME = 'nantiangong_load'
const DEFAULT_API_PORT = 3400
const DEFAULT_WEB_PORT = 5400

/** 絕對不可以送請求或占用的 port */
export const FORBIDDEN_PORTS: ReadonlyMap<number, string> = new Map([
  [5200, 'ngrok 正式版 web'],
  [3100, 'ngrok 正式版 API'],
  [5173, '開發 web'],
  [3000, '開發 API'],
  [3300, 'E2E API'],
  [5300, 'E2E web'],
  [55432, '開發資料庫'],
])

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

export interface LoadEnvironment extends E2EEnvironment {
  /** 壓測請求送往 web 的位址（固定 IPv4，讓所有請求在 API 眼中是同一個來源） */
  readonly webTarget: string
}

/**
 * 以 E2E 的 env.ts 組出壓測環境：DB nantiangong_load、API 3400、web 5400。
 * env.ts 的 E2E_DATABASE_URL 優先於 E2E_DB_NAME，因此先移除，避免誤用 E2E 的完整連線字串。
 */
export function buildLoadEnvironment(env: NodeJS.ProcessEnv = process.env): LoadEnvironment {
  const dbName = env.LOAD_DB_NAME?.trim() || DEFAULT_DB_NAME
  if (!/^[A-Za-z0-9_]+$/.test(dbName) || !/load/i.test(dbName)) {
    throw new LoadSetupError(`拒絕使用資料庫「${dbName}」：壓測資料庫名稱只能有英數字與底線，而且必須包含 load（每次執行會整個重建）`)
  }
  const apiPort = readPort(env.LOAD_API_PORT, 'LOAD_API_PORT', DEFAULT_API_PORT)
  const webPort = readPort(env.LOAD_WEB_PORT, 'LOAD_WEB_PORT', DEFAULT_WEB_PORT)
  if (apiPort === webPort) throw new LoadSetupError(`LOAD_API_PORT 與 LOAD_WEB_PORT 不可相同（${apiPort}）`)

  delete env.E2E_DATABASE_URL
  env.E2E_DB_NAME = dbName
  env.E2E_API_PORT = String(apiPort)
  env.E2E_WEB_PORT = String(webPort)
  const e2e = getE2EEnvironment()

  // env.ts 有快取；確認拿到的確實是壓測的值，而不是先前以其他設定建立的環境
  if (e2e.databaseName !== dbName || e2e.apiPort !== apiPort || e2e.webPort !== webPort) {
    throw new LoadSetupError('E2E 環境設定已被其他設定初始化，無法切換到壓測環境')
  }
  const database = new URL(e2e.databaseUrl)
  if (!LOOPBACK_HOSTS.has(database.hostname)) {
    throw new LoadSetupError(`拒絕使用非本機資料庫（${database.hostname}）`)
  }
  if (FORBIDDEN_PORTS.has(Number(database.port || '5432'))) {
    throw new LoadSetupError(`拒絕使用 port ${database.port} 的資料庫（${FORBIDDEN_PORTS.get(Number(database.port))}）`)
  }
  return { ...e2e, webTarget: `http://127.0.0.1:${webPort}` }
}

function readPort(raw: string | undefined, name: string, fallback: number): number {
  const trimmed = raw?.trim()
  const port = trimmed ? (/^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN) : fallback
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new LoadSetupError(`${name} 必須是 1–65535 的整數，目前為「${trimmed}」`)
  }
  const reserved = FORBIDDEN_PORTS.get(port)
  if (reserved !== undefined) throw new LoadSetupError(`${name} 不可使用 ${port}（${reserved} 正在使用）`)
  return port
}

/** 每一個壓測請求送出前都檢查：只能送到本機的壓測 API 或 web port */
export function assertLoadTarget(target: string | URL, environment: LoadEnvironment): URL {
  const url = typeof target === 'string' ? new URL(target) : target
  const port = Number(url.port || (url.protocol === 'https:' ? '443' : '80'))
  if (!LOOPBACK_HOSTS.has(url.hostname) || (port !== environment.apiPort && port !== environment.webPort)) {
    throw new Error(`拒絕送出請求到 ${url.origin}：壓測只能連到本機 ${environment.apiPort}／${environment.webPort}`)
  }
  if (FORBIDDEN_PORTS.has(port)) throw new Error(`拒絕送出請求到 ${url.origin}（${FORBIDDEN_PORTS.get(port)}）`)
  return url
}
