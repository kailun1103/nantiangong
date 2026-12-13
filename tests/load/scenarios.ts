import { randomInt, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import type { Pool } from 'pg'
import { getOk, isRecord, readPath, runClosedLoop, summarizeLatency, tallyOutcomes, timedRequest, type TimedResponse } from './http.ts'
import {
  assertLoadTarget,
  DEFAULT_PUBLIC_LIMIT,
  DEFAULT_PUBLIC_TTL_SECONDS,
  type LoadEnvironment,
  type LoadOptions,
  type ScenarioId,
} from './options.ts'
import type { CheckResult, ResultRow } from './report.ts'
import { countAppointmentsByReference, readSlotUsage, type LoadFixtures, type SlotFixture } from './setup.ts'

/*
 * 四個情境：
 *   A 很多人同時看官網（經 web 的 SSR 頁面）
 *   B 很多人同時查可預約時段（經 web 的 /api 代理）
 *   C 很多人同時送出預約，集中在少數名額有限的時段；跑完比對資料庫，確認沒有超收
 *   P 頻率限制保護：預設上限下，同一來源短時間大量送預約會被擋（429），系統仍正常
 */

export interface ScenarioOutcome {
  readonly rows: ResultRow[]
  readonly checks: CheckResult[]
  readonly details: Record<string, unknown>
}

const APPOINTMENTS_PATH = '/api/v1/appointments'
// 一般瀏覽器的 User-Agent：SSR 對機器人（isbot）會等整頁完成才送出，對瀏覽器則串流回應
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function slotsPath(serviceId: string): string {
  return `/api/v1/slots?serviceId=${encodeURIComponent(serviceId)}`
}

// ── A、B：固定時間內持續送請求 ───────────────────────────────

export interface ThroughputSpec {
  readonly scenario: ScenarioId
  readonly label: string
  readonly paths: readonly string[]
  readonly headers: Readonly<Record<string, string>>
}

export function pageSpec(fixtures: LoadFixtures): ThroughputSpec {
  return {
    scenario: 'A',
    label: '瀏覽官網',
    paths: fixtures.pagePaths,
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'accept-encoding': 'gzip, deflate, br',
      'accept-language': 'zh-TW,zh;q=0.9',
      'user-agent': BROWSER_USER_AGENT,
    },
  }
}

export function slotSpec(fixtures: LoadFixtures): ThroughputSpec {
  return {
    scenario: 'B',
    label: '查詢時段',
    paths: fixtures.services.map((service) => slotsPath(service.serviceId)),
    headers: { accept: 'application/json', 'accept-encoding': 'gzip, deflate, br', 'user-agent': BROWSER_USER_AGENT },
  }
}

export async function runThroughput(
  environment: LoadEnvironment,
  spec: ThroughputSpec,
  options: LoadOptions,
  log: (message: string) => void,
): Promise<ScenarioOutcome> {
  const origin = assertLoadTarget(environment.webTarget, environment).origin
  // 先逐一確認每個網址都正常，否則量到的只是錯誤頁；同時記下回應的 Connection 標頭（是否保持連線）
  const connectionHeaders: Record<string, string> = {}
  for (const target of spec.paths) {
    const response = await timedRequest(environment, `${origin}${target}`, { headers: { ...spec.headers } })
    if (response.status !== 200) {
      throw new Error(`${spec.scenario} 的 ${target} 回應 ${response.status || response.failure}，無法進行量測`)
    }
    connectionHeaders[target] = response.connection ?? '（未提供）'
  }
  const closing = Object.entries(connectionHeaders).filter(([, value]) => value.toLowerCase() === 'close')
  if (closing.length > 0) {
    log(`注意：${spec.scenario} 有 ${closing.length} 個網址回應 Connection: close，每個請求都要重新建立連線`)
  }

  if (options.warmupSeconds > 0) {
    log(`${spec.scenario} ${spec.label}：暖機 ${options.warmupSeconds} 秒（不列入結果）`)
    await runClosedLoop(environment, {
      origin,
      paths: spec.paths,
      headers: spec.headers,
      connections: Math.min(5, options.levels[0] ?? 1),
      durationSeconds: options.warmupSeconds,
    })
  }

  const rows: ResultRow[] = []
  const checks: CheckResult[] = []
  const perPath: Record<string, unknown> = {}
  for (const connections of options.levels) {
    log(`${spec.scenario} ${spec.label}：${connections} 個同時連線，${options.durationSeconds} 秒`)
    const result = await runClosedLoop(environment, {
      origin,
      paths: spec.paths,
      headers: spec.headers,
      connections,
      durationSeconds: options.durationSeconds,
    })
    const row: ResultRow = {
      scenario: spec.scenario,
      label: spec.label,
      connections,
      requests: result.requests,
      durationSeconds: result.elapsedSeconds,
      rps: result.elapsedSeconds > 0 ? result.requests / result.elapsedSeconds : 0,
      latency: summarizeLatency(result.latencies),
      errors: result.errors,
      timeouts: result.timeouts,
      non2xx: result.non2xx,
      statusCodes: result.statusCodes,
    }
    rows.push(row)
    perPath[String(connections)] = result.perPath
    checks.push({
      scenario: spec.scenario,
      name: `${connections} 個同時連線全部成功`,
      passed: row.requests > 0 && row.errors === 0 && row.non2xx === 0,
      detail: `${row.requests} 筆回應，連線錯誤 ${row.errors}（逾時 ${row.timeouts}），非 2xx ${row.non2xx}`,
    })
  }
  return {
    rows,
    checks,
    details: {
      [`${spec.scenario}.paths`]: spec.paths,
      [`${spec.scenario}.connectionHeader`]: connectionHeaders,
      [`${spec.scenario}.perPathByConnections`]: perPath,
    },
  }
}

// ── 同時送出預約 ───────────────────────────────────────────

export interface BookingPlan {
  readonly slot: SlotFixture
  readonly forwardedFor: string | undefined
}

export interface BookingResult {
  readonly plan: BookingPlan
  readonly response: TimedResponse
}

function randomMobile(): string {
  return `09${String(randomInt(0, 100_000_000)).padStart(8, '0')}`
}

/** 每筆都用新的 Idempotency-Key 與合法資料（CreateAppointmentDto），全部同時送出 */
export async function sendBookings(
  environment: LoadEnvironment,
  serviceId: string,
  plans: readonly BookingPlan[],
): Promise<{ results: BookingResult[]; elapsedSeconds: number }> {
  const target = `${environment.webTarget}${APPOINTMENTS_PATH}`
  const started = performance.now()
  const results = await Promise.all(
    plans.map(async (plan, index) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': randomUUID(),
        // 公開預約略過 CSRF token，但 Origin 仍必須是官網網址
        Origin: environment.appOrigin,
        'User-Agent': BROWSER_USER_AGENT,
      }
      if (plan.forwardedFor !== undefined) headers['X-Forwarded-For'] = plan.forwardedFor
      const body = JSON.stringify({
        serviceId,
        slotId: plan.slot.id,
        participantName: `壓測民眾${index + 1}`,
        phone: randomMobile(),
      })
      const response = await timedRequest(environment, target, { method: 'POST', headers, body, timeoutMs: 60_000 })
      return { plan, response }
    }),
  )
  return { results, elapsedSeconds: (performance.now() - started) / 1000 }
}

function burstRow(scenario: ScenarioId, label: string, results: readonly BookingResult[], elapsedSeconds: number): ResultRow {
  const responses = results.map((result) => result.response)
  const received = responses.filter((response) => response.status !== 0)
  const statusCodes: Record<string, number> = {}
  for (const response of received) statusCodes[String(response.status)] = (statusCodes[String(response.status)] ?? 0) + 1
  return {
    scenario,
    label,
    connections: results.length,
    requests: received.length,
    durationSeconds: elapsedSeconds,
    rps: elapsedSeconds > 0 ? received.length / elapsedSeconds : 0,
    latency: summarizeLatency(responses.map((response) => response.latencyMs)),
    errors: responses.length - received.length,
    timeouts: responses.filter((response) => response.failure?.includes('timeout') === true).length,
    non2xx: received.filter((response) => response.status < 200 || response.status >= 300).length,
    statusCodes,
  }
}

function referenceOf(response: TimedResponse): string | undefined {
  const reference = readPath(response.body, 'data.reference')
  return typeof reference === 'string' ? reference : undefined
}

export async function runBookingBurst(
  environment: LoadEnvironment,
  db: Pool,
  fixtures: LoadFixtures,
  total: number,
  log: (message: string) => void,
): Promise<ScenarioOutcome> {
  const slots = fixtures.bookingSlots
  const capacityTotal = slots.reduce((sum, slot) => sum + slot.capacity, 0)
  log(`C 同時送出預約：${total} 筆同時送到 ${slots.length} 個時段（名額共 ${capacityTotal}）`)

  const plans: BookingPlan[] = Array.from({ length: total }, (_, index) => {
    const slot = slots[index % slots.length]
    if (slot === undefined) throw new Error('沒有壓測時段')
    return { slot, forwardedFor: undefined }
  })
  const { results, elapsedSeconds } = await sendBookings(environment, fixtures.bookingService.serviceId, plans)
  const row = burstRow('C', '同時預約', results, elapsedSeconds)
  const verified = await verifyBookingOutcome(environment, db, fixtures, results)
  return { rows: [row], checks: verified.checks, details: verified.details }
}

/**
 * 比對回應、資料庫與公開時段 API：沒有超收、成功筆數與資料庫一致、名額用完、被拒絕的原因正確。
 * 與送出分開，方便在資料庫被動過手腳的情況下確認檢查真的會失敗（除錯時使用）。
 */
export async function verifyBookingOutcome(
  environment: LoadEnvironment,
  db: Pool,
  fixtures: LoadFixtures,
  results: readonly BookingResult[],
): Promise<{ checks: CheckResult[]; details: Record<string, unknown> }> {
  const slots = fixtures.bookingSlots
  const tally = tallyOutcomes(results.map((result) => result.response))
  const usage = await readSlotUsage(db, slots.map((slot) => slot.id))
  const references = results.flatMap((result) => {
    const reference = result.response.status === 201 ? referenceOf(result.response) : undefined
    return reference === undefined ? [] : [reference]
  })
  const storedReferences = await countAppointmentsByReference(db, references)

  const perSlot = slots.map((slot) => {
    const mine = results.filter((result) => result.plan.slot.id === slot.id)
    const success = mine.filter((result) => result.response.status === 201).length
    const dbUsage = usage.find((item) => item.slotId === slot.id)
    return {
      slot: slot.label,
      slotId: slot.id,
      capacity: slot.capacity,
      requests: mine.length,
      success,
      rejected: mine.length - success,
      activeHolds: dbUsage?.activeHolds ?? -1,
      appointments: dbUsage?.appointments ?? -1,
    }
  })

  // 公開時段 API 看到的剩餘名額，應與資料庫一致
  const slotsBody = await getOk(environment, `${environment.webTarget}${slotsPath(fixtures.bookingService.serviceId)}`, '公開時段 API')
  const publicSlots = readPath(slotsBody, 'data.slots')
  const publicView = slots.map((slot) => {
    const found: unknown = Array.isArray(publicSlots) ? publicSlots.find((item) => isRecord(item) && item.id === slot.id) : undefined
    return { slotId: slot.id, remaining: readPath(found, 'remaining'), status: readPath(found, 'status') }
  })

  const success = results.filter((result) => result.response.status === 201).length
  const rejected = results.filter((result) => result.response.status !== 201)
  const unexpected = rejected.filter((result) => !(result.response.status === 409 && result.response.code === 'SLOT_FULL'))
  const serverErrors = results.filter((result) => result.response.status >= 500 || result.response.status === 0).length

  const checks: CheckResult[] = [
    {
      scenario: 'C',
      name: '沒有任何時段超收',
      passed: perSlot.every((item) => item.success <= item.capacity && item.activeHolds >= 0 && item.activeHolds <= item.capacity),
      detail: perSlot.map((item) => `${item.slot} 名額 ${item.capacity}：成功 ${item.success}、資料庫占用 ${item.activeHolds}`).join('；'),
    },
    {
      scenario: 'C',
      name: '成功回應與資料庫一致',
      passed:
        storedReferences === success &&
        references.length === success &&
        perSlot.every((item) => item.success === item.activeHolds && item.success === item.appointments),
      detail: `201 共 ${success} 筆，其中 ${references.length} 筆有申請編號，資料庫找到 ${storedReferences} 筆`,
    },
    {
      scenario: 'C',
      name: '名額全部用完（沒有誤判額滿）',
      passed: perSlot.every((item) => item.requests < item.capacity || item.success === item.capacity),
      detail: perSlot.map((item) => `${item.slot}：${item.success}／${item.capacity}`).join('；'),
    },
    {
      scenario: 'C',
      name: '被拒絕的都是 409 SLOT_FULL',
      passed: unexpected.length === 0,
      detail: `成功 ${success}、被拒絕 ${rejected.length}（${formatTally(tally)}）；伺服器錯誤或沒有回應 ${serverErrors}`,
    },
    {
      scenario: 'C',
      name: '公開時段 API 顯示的剩餘名額正確',
      passed: perSlot.every((item) => {
        const view = publicView.find((entry) => entry.slotId === item.slotId)
        const remaining = Math.max(0, item.capacity - item.activeHolds)
        return view?.remaining === remaining && (remaining > 0 || view.status === 'FULL')
      }),
      detail: publicView.map((view) => `剩餘 ${String(view.remaining)}（${String(view.status)}）`).join('；'),
    },
  ]

  return {
    checks,
    details: {
      'C.outcomes': tally,
      'C.slots': perSlot,
      'C.publicSlots': publicView,
      'C.unexpectedSamples': unexpected.slice(0, 5).map((result) => ({ status: result.response.status, body: result.response.body })),
    },
  }
}

function formatTally(tally: Readonly<Record<string, number>>): string {
  const entries = Object.entries(tally)
  if (entries.length === 0) return '無'
  return entries.map(([key, count]) => `${key}：${count}`).join('、')
}

// ── P：頻率限制保護 ─────────────────────────────────────────

function isValidRetryAfter(value: string | undefined): boolean {
  if (value === undefined || !/^\d+$/.test(value)) return false
  const seconds = Number(value)
  return seconds >= 1 && seconds <= DEFAULT_PUBLIC_TTL_SECONDS
}

/** 大量請求進行時，同時確認一般瀏覽與查詢仍正常 */
async function probeDuringBurst(environment: LoadEnvironment, fixtures: LoadFixtures): Promise<TimedResponse[]> {
  const targets = [
    ...Array.from({ length: 5 }, () => `${environment.webTarget}/`),
    ...Array.from({ length: 5 }, () => `${environment.webTarget}${slotsPath(fixtures.bookingService.serviceId)}`),
  ]
  return Promise.all(targets.map((target) => timedRequest(environment, target, { headers: { 'User-Agent': BROWSER_USER_AGENT } })))
}

function randomDocumentationIp(): string {
  // 198.51.100.0/24（TEST-NET-2，文件用位址，不會是真實訪客）
  return `198.51.100.${randomInt(1, 255)}`
}

/**
 * 預設限制（每個來源 IP 每 600 秒 20 次）下，從同一來源同時送出大量預約。
 * web 未設定 TRUST_TUNNEL_PROXY 時，一律以實際連線的 IP 覆寫 X-Forwarded-For；
 * 這裡每筆都帶不同的偽造 X-Forwarded-For，確認無法藉此繞過限制。
 */
export async function runProtectionDirect(
  environment: LoadEnvironment,
  db: Pool,
  fixtures: LoadFixtures,
  total: number,
  log: (message: string) => void,
): Promise<ScenarioOutcome> {
  log(`P 頻率限制（直連）：同一來源同時送出 ${total} 筆預約，每筆帶不同的偽造 X-Forwarded-For`)
  const plans: BookingPlan[] = Array.from({ length: total }, () => ({
    slot: fixtures.protectionSlot,
    forwardedFor: randomDocumentationIp(),
  }))
  const [{ results, elapsedSeconds }, probes] = await Promise.all([
    sendBookings(environment, fixtures.bookingService.serviceId, plans),
    probeDuringBurst(environment, fixtures),
  ])
  const row = burstRow('P', '限流（單一來源）', results, elapsedSeconds)
  const responses = results.map((result) => result.response)
  const allowed = responses.filter((response) => response.status !== 429)
  const blocked = responses.filter((response) => response.status === 429)
  const created = allowed.filter((response) => response.status === 201).length
  const [usage] = await readSlotUsage(db, [fixtures.protectionSlot.id])
  const retryAfterValues = [...new Set(blocked.map((response) => response.retryAfter ?? '（無）'))].slice(0, 5)

  const checks: CheckResult[] = [
    {
      scenario: 'P',
      name: `同一來源最多通過 ${DEFAULT_PUBLIC_LIMIT} 筆（偽造 X-Forwarded-For 無效）`,
      passed: allowed.length <= DEFAULT_PUBLIC_LIMIT,
      detail: `送出 ${total} 筆，通過限流 ${allowed.length} 筆、被擋 ${blocked.length} 筆`,
    },
    {
      scenario: 'P',
      name: `上限內的 ${DEFAULT_PUBLIC_LIMIT} 筆都正常受理`,
      passed: allowed.length === DEFAULT_PUBLIC_LIMIT && created === DEFAULT_PUBLIC_LIMIT && usage?.activeHolds === created,
      detail: `通過限流 ${allowed.length} 筆，其中 201 有 ${created} 筆；資料庫占用 ${usage?.activeHolds ?? '？'}（${formatTally(tallyOutcomes(allowed))}）`,
    },
    {
      scenario: 'P',
      name: '超過上限的回 429 RATE_LIMITED 並帶 Retry-After',
      passed: blocked.length === total - DEFAULT_PUBLIC_LIMIT && blocked.every((response) => response.code === 'RATE_LIMITED' && isValidRetryAfter(response.retryAfter)),
      detail: `429 共 ${blocked.length} 筆（${formatTally(tallyOutcomes(blocked))}），Retry-After：${retryAfterValues.length === 0 ? '無' : `${retryAfterValues.join('、')} 秒`}`,
    },
    {
      scenario: 'P',
      name: '大量請求期間官網與時段查詢正常',
      passed: probes.every((probe) => probe.status === 200),
      detail: `同時送出 ${probes.length} 筆 GET（首頁、時段查詢）：${formatTally(tallyOutcomes(probes))}，最慢 ${summarizeLatency(probes.map((probe) => probe.latencyMs)).max} ms`,
    },
  ]
  return {
    rows: [row],
    checks,
    details: {
      'P.direct.outcomes': tallyOutcomes(responses),
      'P.direct.retryAfter': retryAfterValues,
      'P.direct.probeLatency': summarizeLatency(probes.map((probe) => probe.latencyMs)),
    },
  }
}

const VISITOR_A = '203.0.113.10'
const VISITOR_B = '203.0.113.20'

/**
 * web 設定 TRUST_TUNNEL_PROXY=true（前面接 ngrok 這類本機通道，正式展示用的模式）：
 * 從 loopback 來的請求採用 X-Forwarded-For 的最後一筆作為訪客 IP，所以每位訪客各自計算上限。
 * 也確認只看最後一筆：在前面塞別的 IP 不能換到新的額度。
 */
export async function runProtectionTunnel(
  environment: LoadEnvironment,
  fixtures: LoadFixtures,
  log: (message: string) => void,
): Promise<ScenarioOutcome> {
  const perVisitor = DEFAULT_PUBLIC_LIMIT + 10
  log(`P 頻率限制（通道模式）：兩位訪客各同時送出 ${perVisitor} 筆預約`)
  const plans: BookingPlan[] = [
    ...Array.from({ length: perVisitor }, () => ({ slot: fixtures.protectionSlot, forwardedFor: VISITOR_A })),
    ...Array.from({ length: perVisitor }, () => ({ slot: fixtures.protectionSlot, forwardedFor: VISITOR_B })),
  ]
  const { results, elapsedSeconds } = await sendBookings(environment, fixtures.bookingService.serviceId, plans)
  const row = burstRow('P', '限流（通道模式）', results, elapsedSeconds)
  const allowedFor = (ip: string): number =>
    results.filter((result) => result.plan.forwardedFor === ip && result.response.status === 201).length

  // 訪客 A 的額度已用完；在前面加上其他 IP，最後一筆仍是 A
  const spoofed = await sendBookings(
    environment,
    fixtures.bookingService.serviceId,
    Array.from({ length: 5 }, () => ({ slot: fixtures.protectionSlot, forwardedFor: `${randomDocumentationIp()}, ${VISITOR_A}` })),
  )
  const spoofedResponses = spoofed.results.map((result) => result.response)

  const allowedA = allowedFor(VISITOR_A)
  const allowedB = allowedFor(VISITOR_B)
  const checks: CheckResult[] = [
    {
      scenario: 'P',
      name: `通道模式：每位訪客各自計算，各通過 ${DEFAULT_PUBLIC_LIMIT} 筆`,
      passed: allowedA === DEFAULT_PUBLIC_LIMIT && allowedB === DEFAULT_PUBLIC_LIMIT,
      detail: `訪客 A（${VISITOR_A}）通過 ${allowedA}／${perVisitor}，訪客 B（${VISITOR_B}）通過 ${allowedB}／${perVisitor}（${formatTally(tallyOutcomes(results.map((result) => result.response)))}）`,
    },
    {
      scenario: 'P',
      name: '通道模式：只採用 X-Forwarded-For 最後一筆，前面塞 IP 無法繞過',
      passed: spoofedResponses.every((response) => response.status === 429),
      detail: `「偽造 IP, 訪客 A」送 ${spoofedResponses.length} 筆：${formatTally(tallyOutcomes(spoofedResponses))}`,
    },
  ]
  return { rows: [row], checks, details: { 'P.tunnel.outcomes': tallyOutcomes(results.map((result) => result.response)) } }
}

/** 所有情境結束後，確認 API、web 都還在且正常回應 */
export async function checkSystemHealthy(environment: LoadEnvironment, fixtures: LoadFixtures, scenario: ScenarioId): Promise<CheckResult> {
  const targets = [
    `${environment.apiOrigin}/api/v1/health/ready`,
    `${environment.webTarget}/`,
    `${environment.webTarget}${slotsPath(fixtures.bookingService.serviceId)}`,
  ]
  const responses = await Promise.all(
    targets.map((target) => timedRequest(environment, target, { headers: { 'User-Agent': BROWSER_USER_AGENT }, timeoutMs: 15_000 })),
  )
  return {
    scenario,
    name: '測試後系統仍正常（API 就緒、首頁、時段查詢）',
    passed: responses.every((response) => response.status === 200),
    detail: responses
      .map((response, index) => `${new URL(targets[index] ?? '').pathname} → ${response.status || response.failure}（${response.latencyMs.toFixed(0)} ms）`)
      .join('；'),
  }
}
