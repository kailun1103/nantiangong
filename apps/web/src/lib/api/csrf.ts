import { InvalidResponseError, readResponseBody, toApiError, toTransportError } from './errors'

/*
 * CSRF 保護：變更類請求（POST／PUT／PATCH／DELETE）帶 X-CSRF-Token。
 * - 第一次變更請求前才向 API 取 token，之後重複使用；
 * - API 回 403 且 code 為 CSRF_INVALID（token 過期或 session 換過）時，重取一次並重送；
 * - 登入、登出後 session 改變，呼叫 resetCsrfToken() 讓下一次請求重新取得。
 */

export const CSRF_HEADER = 'X-CSRF-Token'
export const CSRF_PATH = '/api/v1/auth/csrf'
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

type FetchImpl = (input: Request) => Promise<Response>

interface CsrfFetchOptions {
  /** 實際送出請求的 fetch */
  fetch: FetchImpl
  /** 取得 token 的網址；瀏覽器用同源相對路徑 */
  csrfUrl: string
}

export interface CsrfFetch {
  (request: Request): Promise<Response>
  /** 清除已取得的 token（登入、登出後呼叫） */
  reset: () => void
}

function readToken(body: unknown): string {
  if (
    typeof body === 'object' &&
    body !== null &&
    'data' in body &&
    typeof body.data === 'object' &&
    body.data !== null &&
    'token' in body.data &&
    typeof body.data.token === 'string' &&
    body.data.token
  ) {
    return body.data.token
  }
  throw new InvalidResponseError('CSRF token 缺少 data.token')
}

async function readErrorCode(response: Response): Promise<string | undefined> {
  const body = await readResponseBody(response)
  return toApiError(response, body).code
}

export function createCsrfFetch(options: CsrfFetchOptions): CsrfFetch {
  let token: string | null = null
  let pending: Promise<string> | null = null
  // reset 之後，先前尚未完成的取 token 請求不可再寫回舊值
  let generation = 0

  async function send(request: Request): Promise<Response> {
    try {
      return await options.fetch(request)
    } catch (error) {
      throw toTransportError(error)
    }
  }

  async function requestToken(): Promise<string> {
    const response = await send(
      new Request(options.csrfUrl, { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'same-origin' }),
    )
    const body = await readResponseBody(response)
    if (!response.ok) throw toApiError(response, body)
    return readToken(body)
  }

  function getToken(): Promise<string> {
    if (token) return Promise.resolve(token)
    if (!pending) {
      const current = ++generation
      pending = requestToken()
        .then((value) => {
          if (current === generation) token = value
          return value
        })
        .finally(() => {
          if (current === generation) pending = null
        })
    }
    return pending
  }

  function reset(): void {
    generation += 1
    token = null
    pending = null
  }

  async function csrfFetch(request: Request): Promise<Response> {
    if (!MUTATING_METHODS.has(request.method.toUpperCase())) return send(request)

    // 先複製一份，body 送出後無法再讀；重試時使用
    const retry = request.clone()
    request.headers.set(CSRF_HEADER, await getToken())
    const response = await send(request)
    if (response.status !== 403) return response
    if ((await readErrorCode(response.clone())) !== 'CSRF_INVALID') return response

    reset()
    retry.headers.set(CSRF_HEADER, await getToken())
    return send(retry)
  }

  return Object.assign(csrfFetch, { reset })
}
