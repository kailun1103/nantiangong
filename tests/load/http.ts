import { performance } from 'node:perf_hooks'
import { assertLoadTarget, type LoadEnvironment } from './options.ts'

/*
 * 壓測的單筆請求與統計。所有請求都先經過 assertLoadTarget，確保只會送到本機的壓測 port。
 */

export interface TimedResponse {
  /** 0 表示連線錯誤或逾時（沒有收到回應） */
  readonly status: number
  /** API 錯誤格式 { error: { code } } 的 code */
  readonly code: string | undefined
  readonly latencyMs: number
  readonly body: unknown
  readonly retryAfter: string | undefined
  /** 回應的 Connection 標頭（keep-alive／close） */
  readonly connection: string | undefined
  /** 連線錯誤或逾時的原因 */
  readonly failure: string | undefined
}

export async function timedRequest(
  environment: LoadEnvironment,
  target: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {},
): Promise<TimedResponse> {
  const url = assertLoadTarget(target, environment)
  const started = performance.now()
  try {
    const response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: init.headers,
      body: init.body,
      signal: AbortSignal.timeout(init.timeoutMs ?? 30_000),
    })
    const text = await response.text()
    const latencyMs = performance.now() - started
    const body = parseJson(text)
    return {
      status: response.status,
      code: readErrorCode(body),
      latencyMs,
      body,
      retryAfter: response.headers.get('retry-after') ?? undefined,
      connection: response.headers.get('connection') ?? undefined,
      failure: undefined,
    }
  } catch (error) {
    return {
      status: 0,
      code: undefined,
      latencyMs: performance.now() - started,
      body: undefined,
      retryAfter: undefined,
      connection: undefined,
      failure: error instanceof Error ? error.message : String(error),
    }
  }
}

function parseJson(text: string): unknown {
  if (text === '') return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    // HTML 或其他非 JSON 回應：保留前段文字方便排查
    return text.slice(0, 200)
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 依「a.b.c」路徑讀取巢狀值 */
export function readPath(value: unknown, dotted: string): unknown {
  let current = value
  for (const key of dotted.split('.')) {
    if (!isRecord(current)) return undefined
    current = current[key]
  }
  return current
}

function readErrorCode(body: unknown): string | undefined {
  const code = readPath(body, 'error.code')
  return typeof code === 'string' ? code : undefined
}

// ── 固定時間內持續送請求（情境 A、B） ─────────────────────────

export interface LoopResult {
  readonly requests: number
  readonly elapsedSeconds: number
  readonly latencies: readonly number[]
  readonly errors: number
  readonly timeouts: number
  readonly non2xx: number
  readonly statusCodes: Record<string, number>
  /** 各路徑的回應時間，用來找出哪一頁比較慢 */
  readonly perPath: Record<string, { requests: number; latency: LatencySummary; statusCodes: Record<string, number> }>
}

/**
 * 封閉式迴圈：connections 個「使用者」各自「送出 → 等回應讀完 → 立刻送下一個」，輪流請求 paths，持續 durationSeconds。
 * 不用 autocannon：web 的 /api 代理每個回應都帶 Connection: close，autocannon 仍在同一條連線送下一個請求，
 * 會出現大量 ECONNRESET 並把回應時間算錯（reconnectRate 又會丟掉回應）。fetch 會像瀏覽器一樣遵守 Connection: close。
 */
export async function runClosedLoop(
  environment: LoadEnvironment,
  spec: { origin: string; paths: readonly string[]; headers: Readonly<Record<string, string>>; connections: number; durationSeconds: number },
): Promise<LoopResult> {
  const targets = spec.paths.map((target) => ({ path: target, url: assertLoadTarget(`${spec.origin}${target}`, environment) }))
  const latencies: number[] = []
  const pathLatencies = new Map<string, number[]>(spec.paths.map((target) => [target, []]))
  const pathCodes = new Map<string, Record<string, number>>(spec.paths.map((target) => [target, {}]))
  const statusCodes: Record<string, number> = {}
  let errors = 0
  let timeouts = 0
  let non2xx = 0

  const started = performance.now()
  const deadline = started + spec.durationSeconds * 1000
  const worker = async (offset: number): Promise<void> => {
    for (let index = offset; performance.now() < deadline; index += 1) {
      const target = targets[index % targets.length]
      if (target === undefined) return
      const sent = performance.now()
      try {
        const response = await fetch(target.url, { headers: { ...spec.headers }, signal: AbortSignal.timeout(30_000) })
        await response.arrayBuffer()
        const latency = performance.now() - sent
        latencies.push(latency)
        pathLatencies.get(target.path)?.push(latency)
        const code = String(response.status)
        statusCodes[code] = (statusCodes[code] ?? 0) + 1
        const codes = pathCodes.get(target.path)
        if (codes !== undefined) codes[code] = (codes[code] ?? 0) + 1
        if (response.status < 200 || response.status >= 300) non2xx += 1
      } catch (error) {
        errors += 1
        if (error instanceof Error && error.name === 'TimeoutError') timeouts += 1
      }
    }
  }
  await Promise.all(Array.from({ length: spec.connections }, (_, offset) => worker(offset)))
  const elapsedSeconds = (performance.now() - started) / 1000

  const perPath: LoopResult['perPath'] = {}
  for (const target of spec.paths) {
    const samples = pathLatencies.get(target) ?? []
    perPath[target] = { requests: samples.length, latency: summarizeLatency(samples), statusCodes: pathCodes.get(target) ?? {} }
  }
  return { requests: latencies.length, elapsedSeconds, latencies, errors, timeouts, non2xx, statusCodes, perPath }
}

/** 必須回 200 的 GET；回傳 JSON 本文 */
export async function getOk(environment: LoadEnvironment, target: string, label: string): Promise<unknown> {
  const response = await timedRequest(environment, target, { headers: { Accept: 'application/json' }, timeoutMs: 15_000 })
  if (response.status !== 200) {
    throw new Error(`${label}（${target}）回應 ${response.status || response.failure}：${JSON.stringify(response.body)}`)
  }
  return response.body
}

// ── 統計 ────────────────────────────────────────────────

export interface LatencySummary {
  readonly p50: number
  readonly p97_5: number
  readonly p99: number
  readonly max: number
  readonly mean: number
}

/** 最近排名法的百分位數（毫秒，四捨五入到 0.1） */
export function summarizeLatency(samples: readonly number[]): LatencySummary {
  if (samples.length === 0) return { p50: 0, p97_5: 0, p99: 0, max: 0, mean: 0 }
  const sorted = [...samples].sort((left, right) => left - right)
  const at = (percent: number): number => sorted[Math.min(sorted.length - 1, Math.ceil((percent / 100) * sorted.length) - 1)] ?? 0
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length
  return { p50: round(at(50)), p97_5: round(at(97.5)), p99: round(at(99)), max: round(sorted.at(-1) ?? 0), mean: round(mean) }
}

function round(value: number): number {
  return Math.round(value * 10) / 10
}

/** 「201」「409 SLOT_FULL」「連線錯誤」這類分類的筆數 */
export function tallyOutcomes(responses: readonly TimedResponse[]): Record<string, number> {
  const tally: Record<string, number> = {}
  for (const response of responses) {
    const key = response.status === 0 ? '連線錯誤／逾時' : response.code ? `${response.status} ${response.code}` : String(response.status)
    tally[key] = (tally[key] ?? 0) + 1
  }
  return tally
}
