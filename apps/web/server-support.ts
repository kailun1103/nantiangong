/*
 * 正式入口（server.ts）與 Vite 開發伺服器共用的伺服器設定：
 * 載入專案根目錄 .env、讀取 port 與 API 位址、建立 /api 與 /media 同源代理。
 * 本檔由 Node 直接去除型別後執行，只能使用可擦除的 TypeScript 語法。
 */
import { randomUUID } from 'node:crypto'
import { ServerResponse, type IncomingMessage } from 'node:http'
import type { Socket } from 'node:net'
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

export function readInternalApiOrigin(): string {
  const raw = process.env.INTERNAL_API_ORIGIN
  if (!raw) throw new Error('缺少環境變數 INTERNAL_API_ORIGIN（例如 http://127.0.0.1:3000），請在專案根目錄的 .env 設定')
  let url: URL
  try {
    url = new URL(raw)
  } catch (cause) {
    throw new Error(`INTERNAL_API_ORIGIN 不是有效網址：${raw}`, { cause })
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

/**
 * web 伺服器是瀏覽器直接連線的第一站，X-Forwarded-* 一律以本次連線的實際值覆寫。
 * 不能沿用（或附加在）瀏覽器自帶的值：API 信任 loopback 代理，若保留偽造的 X-Forwarded-For，
 * 從本機連線的請求就能任意指定來源 IP，繞過登入與公開表單的限流。
 */
function setForwardedHeaders(req: IncomingMessage): void {
  const socket = req.socket
  const encrypted = 'encrypted' in socket && socket.encrypted === true
  const host = req.headers.host
  const port = host?.match(/:(\d+)$/)?.[1] ?? (encrypted ? '443' : '80')
  if (socket.remoteAddress) req.headers['x-forwarded-for'] = socket.remoteAddress
  else delete req.headers['x-forwarded-for']
  if (host) req.headers['x-forwarded-host'] = host
  else delete req.headers['x-forwarded-host']
  req.headers['x-forwarded-proto'] = encrypted ? 'https' : 'http'
  req.headers['x-forwarded-port'] = port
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
 * - 送出本次連線的 X-Forwarded-For／Host／Proto／Port（覆寫瀏覽器自帶的值），API 據此記錄來源與限流；
 * - 移除套件預設的純文字錯誤回應，改用上方的 JSON 502。
 */
export function createApiProxy(target: string): RequestHandler {
  return createProxyMiddleware({
    target,
    // 不用套件的 xfwd：它會把新值附加在瀏覽器送來的標頭後面；改在 start 事件（建立轉送請求前）自行設定
    xfwd: false,
    pathFilter: (pathname) => isProxiedPath(pathname),
    ejectPlugins: true,
    plugins: [debugProxyErrorsPlugin, proxyEventsPlugin],
    on: { start: setForwardedHeaders, error: respondApiUnavailable },
  })
}
