/*
 * 正式入口（server.ts）與 Vite 開發伺服器共用的伺服器設定：
 * 載入專案根目錄 .env、讀取 port 與 API 位址、建立 /api 與 /media 同源代理。
 * 本檔由 Node 直接去除型別後執行，只能使用可擦除的 TypeScript 語法。
 */
import { randomUUID } from 'node:crypto'
import { Agent, ServerResponse, type IncomingMessage } from 'node:http'
import { isIP, type Socket } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import {
  createProxyMiddleware,
  debugProxyErrorsPlugin,
  proxyEventsPlugin,
  type RequestHandler,
} from 'http-proxy-middleware'

export const webRoot = path.dirname(fileURLToPath(import.meta.url))
export const repoRoot = path.resolve(webRoot, '../..')

/** 代理的路徑前綴；瀏覽器只對同源發出請求，Cookie 因此維持同源 */
const PROXIED_PREFIXES = ['/api', '/media']

/**
 * 載入根目錄 .env。已存在的環境變數優先（部署環境可直接注入）；
 * 檔案不存在時沿用現有環境變數，其他讀取錯誤直接丟出。
 */
export function loadRootEnv(): void {
  const result = dotenv.config({ path: path.join(repoRoot, '.env'), quiet: true })
  if (result.error && !isFileMissing(result.error)) throw result.error
}

function isFileMissing(error: Error): boolean {
  return 'code' in error && error.code === 'ENOENT'
}

export function readWebPort(): number {
  const raw = process.env.WEB_PORT ?? '5173'
  const port = Number(raw)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`WEB_PORT 必須是 1–65535 的整數，目前是「${raw}」`)
  }
  return port
}

/**
 * TRUST_TUNNEL_PROXY：web 前面接 ngrok、Cloudflare Tunnel 這類「在本機執行的通道程式」時設 true。
 * 未設定時為 false，維持「一律以實際連線覆寫 X-Forwarded-*」的行為。
 */
export function readTrustTunnelProxy(): boolean {
  const raw = process.env.TRUST_TUNNEL_PROXY
  if (raw === undefined || raw === '' || raw === 'false') return false
  if (raw === 'true') return true
  throw new Error(`TRUST_TUNNEL_PROXY 必須是 true 或 false，目前是「${raw}」`)
}

export function readInternalApiOrigin(): string {
  const raw = process.env.INTERNAL_API_ORIGIN
  if (!raw) throw new Error('缺少環境變數 INTERNAL_API_ORIGIN（例如 http://127.0.0.1:3000），請在專案根目錄的 .env 設定')
  let url: URL
  try {
    url = new URL(raw)
  } catch (cause) {
    throw new Error(`INTERNAL_API_ORIGIN 不是有效網址：${raw}`, { cause })
  }
  // 少寫 http:// 時（例如 localhost:3000）URL 仍解析得出來，但 origin 是字串 "null"，代理會靜默失敗
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`INTERNAL_API_ORIGIN 必須以 http:// 或 https:// 開頭（例如 http://127.0.0.1:3000）：${raw}`)
  }
  return url.origin
}

function isProxiedPath(pathname: string): boolean {
  return PROXIED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

function readRequestId(req: IncomingMessage): string {
  const header = req.headers['x-request-id']
  return typeof header === 'string' && header ? header : randomUUID()
}

/**
 * API 無法連線時回 502，格式與 API 錯誤一致，前端可統一轉成 ApiError 顯示。
 * 回應已開始傳送時無法改寫狀態碼，只能中斷連線讓瀏覽器知道失敗。
 */
function respondApiUnavailable(error: Error, req: IncomingMessage, res: ServerResponse | Socket): void {
  const requestId = readRequestId(req)
  console.error(`[api-proxy] ${req.method ?? 'GET'} ${req.url ?? ''} 無法連到 API（requestId=${requestId}）：${error.message}`)
  if (!(res instanceof ServerResponse)) {
    // WebSocket 升級連線沒有 HTTP 回應可寫，直接關閉
    res.destroy()
    return
  }
  if (res.headersSent) {
    res.destroy(error)
    return
  }
  const body = JSON.stringify({
    error: { code: 'API_UNAVAILABLE', message: '系統服務暫時無法連線，請稍後再試。', fieldErrors: {}, requestId },
  })
  res.writeHead(502, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Request-Id': requestId,
  })
  res.end(body)
}

export interface ForwardedValues {
  for: string | undefined
  host: string | undefined
  proto: 'http' | 'https'
  port: string
}

/** 逗號分隔標頭的最後一筆：通道程式把訪客資訊附加在最後（或直接覆寫成一筆），前面的可能是訪客自己偽造的 */
function lastHeaderEntry(value: string | string[] | undefined): string | undefined {
  const joined = Array.isArray(value) ? value.join(',') : value
  const last = joined?.split(',').at(-1)?.trim()
  return last ? last : undefined
}

function isLoopback(address: string | undefined): boolean {
  if (!address) return false
  return address === '::1' || address.startsWith('127.') || address.startsWith('::ffff:127.')
}

/**
 * 決定轉給 API 的 X-Forwarded-For／Host／Proto／Port。
 *
 * 預設：web 伺服器是瀏覽器直接連線的第一站，一律以本次連線的實際值為準。
 * 不能沿用（或附加在）瀏覽器自帶的值：API 信任 loopback 代理，若保留偽造的 X-Forwarded-For，
 * 從本機連線的請求就能任意指定來源 IP，繞過登入與公開表單的限流。
 *
 * trustTunnelProxy：前面接在本機執行的通道程式（ngrok 等）時，所有訪客都從 loopback 連進來，
 * 實際連線一律是本機的 http，登入 Cookie（Secure）會被拒絕、所有訪客也會共用同一個限流額度。
 * 這時只對 loopback 連線採用通道送來的值，而且只取最後一筆（通道自己加的那筆）；
 * IP 格式不對或缺少時，退回實際連線的值。非 loopback 連線照舊不信任。
 */
export function resolveForwardedValues(req: IncomingMessage, trustTunnelProxy: boolean): ForwardedValues {
  const socket = req.socket
  const encrypted = 'encrypted' in socket && socket.encrypted === true
  let clientIp = socket.remoteAddress
  let proto: 'http' | 'https' = encrypted ? 'https' : 'http'

  if (trustTunnelProxy && isLoopback(socket.remoteAddress)) {
    const forwardedFor = lastHeaderEntry(req.headers['x-forwarded-for'])
    if (forwardedFor && isIP(forwardedFor) !== 0) clientIp = forwardedFor
    const forwardedProto = lastHeaderEntry(req.headers['x-forwarded-proto'])?.toLowerCase()
    if (forwardedProto === 'https' || forwardedProto === 'http') proto = forwardedProto
  }

  const host = req.headers.host
  const port = host?.match(/:(\d+)$/)?.[1] ?? (proto === 'https' ? '443' : '80')
  return { for: clientIp, host, proto, port }
}

function applyForwardedHeaders(req: IncomingMessage, values: ForwardedValues): void {
  if (values.for) req.headers['x-forwarded-for'] = values.for
  else delete req.headers['x-forwarded-for']
  if (values.host) req.headers['x-forwarded-host'] = values.host
  else delete req.headers['x-forwarded-host']
  req.headers['x-forwarded-proto'] = values.proto
  req.headers['x-forwarded-port'] = values.port
}

/**
 * 所有回應共用的安全標頭（正式 server.ts 與 Vite 開發伺服器都套用）：
 * - 禁止其他網站以 iframe 嵌入（防點擊劫持）。只允許同源，因為後台草稿預覽的手機寬度以同源 iframe 呈現；
 *   X-Frame-Options 給舊瀏覽器，CSP frame-ancestors 給現代瀏覽器。
 * - X-Content-Type-Options: nosniff，瀏覽器不猜測內容類型。
 * Referrer-Policy 不在這裡設定：瀏覽器預設即 strict-origin-when-cross-origin，
 * 帶 token 的頁面由路由自行設定 no-referrer，避免同一標頭出現兩個值。
 * 經代理的 /api、/media 回應若由 API 自行設定同名標頭，以 API 的值為準。
 */
export function securityHeaders(): (req: IncomingMessage, res: ServerResponse, next: () => void) => void {
  return (_req, res, next) => {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN')
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    next()
  }
}

/**
 * /api 與 /media 代理到 Nest API：
 * - 保留原始路徑、Cookie 與 Set-Cookie；
 * - 送出 X-Forwarded-For／Host／Proto／Port（覆寫瀏覽器自帶的值，規則見 resolveForwardedValues），API 據此記錄來源與限流；
 * - 移除套件預設的純文字錯誤回應，改用上方的 JSON 502。
 */
export function createApiProxy(target: string, options: { trustTunnelProxy?: boolean } = {}): RequestHandler {
  const trustTunnelProxy = options.trustTunnelProxy ?? false
  return createProxyMiddleware({
    target,
    // 重複使用到 API 的連線。沒有 agent 時 http-proxy 會在每個轉送請求加上 Connection: close，
    // 每個 /api、/media 請求都新開一條連線；同時請求一多，本機可用的連線埠會被用光（EADDRINUSE），代理只能回 502。
    // Node 會依 API 回應的 Keep-Alive: timeout 提早釋放閒置連線，避免拿到已被 API 關閉的連線
    agent: new Agent({ keepAlive: true }),
    // 不用套件的 xfwd：它會把新值附加在瀏覽器送來的標頭後面；改在 start 事件（建立轉送請求前）自行設定
    xfwd: false,
    pathFilter: (pathname) => isProxiedPath(pathname),
    ejectPlugins: true,
    plugins: [debugProxyErrorsPlugin, proxyEventsPlugin],
    on: {
      start: (req) => applyForwardedHeaders(req, resolveForwardedValues(req, trustTunnelProxy)),
      error: respondApiUnavailable,
    },
  })
}
