import { CSRF_HEADER, CSRF_PATH } from '../../../lib/api/csrf'
import { ApiError, NetworkError, normalizeFieldErrors } from '../../../lib/api/errors'

/*
 * 上傳單一檔案並回報進度。fetch 無法取得上傳進度，因此這裡用 XMLHttpRequest；
 * CSRF token 與一般 client 相同來源（GET /api/v1/auth/csrf），token 失效時重取一次再送。
 */

export interface UploadOutcome {
  mediaId: string
  duplicate: boolean
  message: string
}

export interface UploadProgress {
  loaded: number
  total: number
}

const UPLOAD_PATH = '/api/v1/admin/media'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseJson(text: string): unknown {
  if (text === '') return null
  try {
    return JSON.parse(text)
  } catch {
    // 代理錯誤頁等非 JSON 內容
    return null
  }
}

/** 只取需要的欄位並檢查型別；完整資料由呼叫端以型別化 client 重新取得 */
function readOutcome(body: unknown): UploadOutcome | null {
  if (!isRecord(body) || !isRecord(body.data)) return null
  const { media, duplicate, message } = body.data
  if (!isRecord(media) || typeof media.id !== 'string' || typeof duplicate !== 'boolean' || typeof message !== 'string') return null
  return { mediaId: media.id, duplicate, message }
}

function toUploadError(status: number, body: unknown, requestId: string | null): ApiError {
  const payload = isRecord(body) && isRecord(body.error) ? body.error : undefined
  const fallback =
    status === 413 ? '檔案太大或像素超過上限' : status === 415 ? '只接受 JPEG、PNG、WebP 圖片' : `上傳失敗（${status}），請稍後再試`
  const fieldErrors = normalizeFieldErrors(payload?.fieldErrors)
  return new ApiError({
    status,
    code: typeof payload?.code === 'string' ? payload.code : `HTTP_${status}`,
    // 欄位錯誤（例如「圖片損壞或不完整」）比概括訊息更具體
    message: fieldErrors.file ?? (typeof payload?.message === 'string' && payload.message ? payload.message : fallback),
    fieldErrors,
    requestId: typeof payload?.requestId === 'string' ? payload.requestId : (requestId ?? undefined),
  })
}

async function fetchCsrfToken(signal?: AbortSignal): Promise<string> {
  let response: Response
  try {
    response = await fetch(CSRF_PATH, { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new NetworkError(error)
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok || !isRecord(body) || !isRecord(body.data) || typeof body.data.token !== 'string') {
    throw toUploadError(response.status, body, response.headers.get('x-request-id'))
  }
  return body.data.token
}

async function send(file: File, token: string, onProgress: (progress: UploadProgress) => void, signal?: AbortSignal) {
  const form = new FormData()
  if (import.meta.env.VITE_PRIVATE_PREVIEW) {
    const { addPreviewSizes } = await import('./previewSizes')
    await addPreviewSizes(form, file, signal)
  } else {
    form.append('file', file, file.name)
  }
  signal?.throwIfAborted()
  return new Promise<{ status: number; body: unknown; requestId: string | null }>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', UPLOAD_PATH)
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.setRequestHeader(CSRF_HEADER, token)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress({ loaded: event.loaded, total: event.total })
    }
    xhr.onload = () => resolve({ status: xhr.status, body: parseJson(xhr.responseText), requestId: xhr.getResponseHeader('x-request-id') })
    xhr.onerror = () => reject(new NetworkError(new Error('上傳連線中斷')))
    xhr.onabort = () => reject(new DOMException('已取消上傳', 'AbortError'))
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(form)
  })
}

export async function uploadMediaFile(
  file: File,
  onProgress: (progress: UploadProgress) => void,
  signal?: AbortSignal,
): Promise<UploadOutcome> {
  for (let attempt = 1; ; attempt += 1) {
    const token = await fetchCsrfToken(signal)
    const result = await send(file, token, onProgress, signal)
    if (result.status >= 200 && result.status < 300) {
      const outcome = readOutcome(result.body)
      if (outcome === null) throw new ApiError({ status: result.status, code: 'INVALID_RESPONSE', message: '系統回應格式不正確' })
      return outcome
    }
    const error = toUploadError(result.status, result.body, result.requestId)
    if (error.code === 'CSRF_INVALID' && attempt === 1) continue
    throw error
  }
}
