import { type Actor, type Env, digest, invalid, notFound, ok, problem } from './common'
import { content } from './content'
import { media } from './media'
import { publicData, type Snapshot } from './public'
import { manage } from './manage'
import { bookingServices } from './booking'
import { adminSlots, publicSlots } from './slots'
import { internalSchedules } from './schedules'
import { adminAppointments, createAppointment } from './appointments'

export async function handleApi(request: Request, env: Env, actor: Actor, cache: { snapshot?: Promise<Snapshot> } = {}) {
  const url = new URL(request.url)
  if (url.origin !== env.APP_ORIGIN || !url.pathname.startsWith('/api/v1/')) return notFound()
  const path = url.pathname.slice('/api/v1/'.length)
  const get = request.method === 'GET'
  if (get && path === 'auth/me') return ok(actor)
  if (!get || path === 'auth/csrf') {
    // Access 每次請求都驗證簽章，寫入另要求同源、自訂標頭與綁定當次 Access token 的 CSRF 值。
    const token = await digest(new TextEncoder().encode('csrf:' + request.headers.get('Cf-Access-Jwt-Assertion')))
    if (get) return ok({ token })
    if (request.headers.get('origin') !== env.APP_ORIGIN || request.headers.get('X-CSRF-Token') !== token) {
      return problem(403, 'CSRF_INVALID')
    }
    const upload = path === 'admin/media' && request.method === 'POST'
    const size = Number(request.headers.get('content-length'))
    const empty = request.method === 'DELETE' || (request.method === 'POST' && /\/(duplicate|trash|restore)$/.test(path) && !size)
    if ((!size && !empty) || size > (upload ? 1200 * 1024 : 384 * 1024)) return problem(413, 'SIZE_LIMIT', '資料過大或缺少長度')
    if (!upload && !empty && !request.headers.get('content-type')?.startsWith('application/json')) return invalid()
  }
  const preview = /^admin\/content\/([A-Z_]+)\/([\w-]+)\/preview$/.exec(path)
  if (get && (path.startsWith('public/') || preview)) {
    cache.snapshot ??= publicData(env.DB)
    return (await cache.snapshot)(path, preview, url.searchParams.get('revisionId'))
  }
  const [, area, ...parts] = path.split('/')
  try {
    // 預約頁（官網）：預覽站只有通過 Access 的編輯者能開啟，送出的申請僅供測試
    if (get && path === 'slots') return await publicSlots(env.DB, url.searchParams)
    if (request.method === 'POST' && path === 'appointments') return await createAppointment(request, env.DB, actor)
    if (!path.startsWith('admin/')) return notFound()
    if (area === 'booking-services') return await bookingServices(request, env.DB, actor, parts)
    if (area === 'slots') return await adminSlots(request, env.DB, actor, parts, url.searchParams)
    if (area === 'internal-schedules') return await internalSchedules(request, env.DB, actor, parts, url.searchParams)
    if (area === 'appointments') return await adminAppointments(request, env.DB, actor, parts, url.searchParams)
    if (area === 'users' || area === 'audit-logs') return await manage(request, env.DB, actor, area, parts, url.searchParams)
    if (area === 'content') return await content(request, env.DB, actor, parts, url.searchParams)
    if (area === 'media') return await media(request, env, actor, parts, url.searchParams)
  } catch (e) {
    if (e instanceof SyntaxError) return invalid()
    throw e
  }
  return notFound()
}
