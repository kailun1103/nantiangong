import { createRemoteJWKSet, jwtVerify } from 'jose'
import { createRequestHandler } from 'react-router'
import * as build from '../apps/web/build-cloudflare/server/index.js'
import { handleApi } from './src/api.ts'
import { eraseExpiredAppointments } from './src/appointments.ts'
import { serveImage } from './src/media.ts'
import { problem } from './src/common.ts'

const render = createRequestHandler(build, 'production')
const keySets = new Map()

async function authenticate(request, env) {
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!assertion || !/^[a-z0-9-]+$/.test(env.ACCESS_TEAM || '') || !env.ACCESS_AUD) return null
  const issuer = 'https://' + env.ACCESS_TEAM + '.cloudflareaccess.com'
  if (!keySets.has(issuer)) keySets.set(issuer, createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)))
  let email
  try {
    const { payload } = await jwtVerify(assertion, keySets.get(issuer), {
      algorithms: ['RS256'],
      issuer,
      audience: env.ACCESS_AUD,
      requiredClaims: ['exp', 'sub', 'email'],
    })
    if (typeof payload.email !== 'string') return null
    email = payload.email.trim().toLowerCase()
  } catch {
    return null
  }
  // 每個請求重新查啟用狀態和角色。Access 只負責驗證信箱。
  return env.DB.prepare('SELECT id,email,name AS displayName,role FROM editors WHERE email=? AND enabled=1').bind(email).first()
}

async function dispatch(request, env) {
  const url = new URL(request.url)
  if (url.origin !== env.APP_ORIGIN) return problem(403, 'FORBIDDEN')
  const actor = await authenticate(request, env)
  if (!actor) return problem(403, 'FORBIDDEN', '限獲授權的編輯者使用')
  const path = url.pathname
  if (path.startsWith('/api/')) return handleApi(request, env, actor)
  if (request.method !== 'GET' && request.method !== 'HEAD') return problem(405, 'METHOD_NOT_ALLOWED')
  if (path.startsWith('/media/')) return serveImage(request, env)
  if (path.startsWith('/assets/') || path === '/favicon.svg') return env.ASSETS.fetch(request)
  if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n')
  if (['/admin', '/admin/', '/admin/login'].includes(path)) return Response.redirect(url.origin + '/admin/content/home', 302)
  // SSR 不經公開網路，也不把 Access 憑證送到外部。每個請求共用一份公開資料快照。
  const context = {
    origin: url.origin,
    fetch: (inner) => handleApi(inner, env, actor, context),
  }
  return build.entry.module.previewRequest.run(context, () => render(request))
}

// 一律不快取，只有圖片例外，而且只存在使用者自己的瀏覽器（private）：
// 首頁主視覺靜態檔的檔名含內容雜湊，可長期保存；/media 每次先回來確認權限與是否有變（304）
function cacheControl(request, response) {
  const path = new URL(request.url).pathname
  if (response.status === 200 && /^\/assets\/hero-[a-z0-9-]+\.[0-9a-f]{12}\.avif$/.test(path)) return 'private, max-age=31536000, immutable'
  // 網站字型：檔名含內容雜湊，不必每頁重新下載
  if (response.status === 200 && /^\/assets\/[\w-]+\.woff2$/.test(path)) return 'private, max-age=31536000, immutable'
  if ((response.status === 200 || response.status === 304) && path.startsWith('/media/')) return 'private, no-cache'
  return 'private, no-store'
}

export default {
  // 每天台北時間 03:00（UTC 19:00）清除保存滿三年的預約個資。時間在 wrangler.jsonc 的 triggers；該檔不能寫註解，部署檢查以 JSON 讀取
  async scheduled(_controller, env) {
    const erased = await eraseExpiredAppointments(env.DB)
    if (erased) console.log('Expired appointment data erased', erased)
  },
  async fetch(request, env) {
    let response
    try {
      response = await dispatch(request, env)
    } catch (error) {
      console.error('Preview request failed', error.name)
      response = problem(500, 'INTERNAL_ERROR', '服務暫時無法使用')
    }
    const result = new Response(response.body, response)
    result.headers.set('Cache-Control', cacheControl(request, response))
    result.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive')
    result.headers.set('X-Content-Type-Options', 'nosniff')
    result.headers.set('Referrer-Policy', 'same-origin')
    result.headers.set('X-Frame-Options', 'SAMEORIGIN')
    result.headers.set('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'")
    return result
  },
}
