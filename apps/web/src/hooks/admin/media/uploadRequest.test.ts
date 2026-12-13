import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CSRF_HEADER } from '../../../lib/api/csrf'
import { ApiError, NetworkError } from '../../../lib/api/errors'
import { uploadMediaFile, type UploadProgress } from './uploadRequest'

/*
 * 上傳照片（XMLHttpRequest，才能回報上傳進度）：
 * - 先取 CSRF token 再送出；token 失效（CSRF_INVALID）時重取一次再送，不無限重試；
 * - 檔案太大、格式不符、圖片損壞時顯示具體原因；
 * - 連線中斷、取消上傳分別回報。
 * 以假的 XMLHttpRequest 與 fetch 模擬瀏覽器。
 */

interface XhrReply {
  status: number
  body?: unknown
  requestId?: string
  /** 模擬連線中斷 */
  networkError?: boolean
}

const replies: XhrReply[] = []
const sent: FakeXhr[] = []

class FakeXhr {
  status = 0
  responseText = ''
  withCredentials = false
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: unknown = null
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  private responseHeaders: Record<string, string> = {}

  open(method: string, url: string) {
    this.method = method
    this.url = url
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }

  getResponseHeader(name: string): string | null {
    return this.responseHeaders[name.toLowerCase()] ?? null
  }

  abort() {
    this.onabort?.()
  }

  send(body: unknown) {
    this.body = body
    sent.push(this)
    const reply = replies.shift()
    if (!reply) return
    queueMicrotask(() => {
      if (reply.networkError) {
        this.onerror?.()
        return
      }
      this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 })
      this.upload.onprogress?.({ lengthComputable: false, loaded: 0, total: 0 })
      this.status = reply.status
      this.responseText = reply.body === undefined ? '' : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body)
      if (reply.requestId) this.responseHeaders['x-request-id'] = reply.requestId
      this.onload?.()
    })
  }
}

let tokenCount = 0
const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>()

beforeEach(() => {
  tokenCount = 0
  replies.length = 0
  sent.length = 0
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(() => {
    tokenCount += 1
    return Promise.resolve(new Response(JSON.stringify({ data: { token: `csrf-${tokenCount}` } }), { status: 200 }))
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const file = () => new File(['fake-image'], '正殿.jpg', { type: 'image/jpeg' })
const success = { status: 201, body: { data: { media: { id: 'm-1', title: '正殿' }, duplicate: false, message: '已上傳' } } }

describe('uploadMediaFile', () => {
  it('帶 CSRF token 以 multipart 上傳，回報可計算的進度', async () => {
    replies.push(success)
    const progress: UploadProgress[] = []
    const outcome = await uploadMediaFile(file(), (p) => progress.push(p))

    expect(outcome).toEqual({ mediaId: 'm-1', duplicate: false, message: '已上傳' })
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/csrf', expect.objectContaining({ credentials: 'same-origin' }))
    const [xhr] = sent
    expect(xhr.method).toBe('POST')
    expect(xhr.url).toBe('/api/v1/admin/media')
    expect(xhr.withCredentials).toBe(true)
    expect(xhr.headers[CSRF_HEADER]).toBe('csrf-1')
    expect(xhr.body).toBeInstanceOf(FormData)
    expect((xhr.body as FormData).get('file')).toMatchObject({ name: '正殿.jpg' })
    expect(progress).toEqual([{ loaded: 50, total: 100 }])
  })

  it('CSRF token 失效時重取一次再送；第二次仍失效就回報錯誤', async () => {
    const csrfInvalid = { status: 403, body: { error: { code: 'CSRF_INVALID', message: 'CSRF token 無效' } } }
    replies.push(csrfInvalid, success)
    await expect(uploadMediaFile(file(), () => undefined)).resolves.toMatchObject({ mediaId: 'm-1' })
    expect(sent.map((x) => x.headers[CSRF_HEADER])).toEqual(['csrf-1', 'csrf-2'])

    sent.length = 0
    replies.push(csrfInvalid, csrfInvalid)
    await expect(uploadMediaFile(file(), () => undefined)).rejects.toMatchObject({ status: 403, code: 'CSRF_INVALID' })
    expect(sent).toHaveLength(2)
  })

  it('檔案太大、格式不符時，沒有伺服器說明也顯示具體原因', async () => {
    replies.push({ status: 413, body: 'Payload Too Large' })
    await expect(uploadMediaFile(file(), () => undefined)).rejects.toMatchObject({ status: 413, message: '檔案太大或像素超過上限' })
    replies.push({ status: 415, requestId: 'req-415' })
    await expect(uploadMediaFile(file(), () => undefined)).rejects.toMatchObject({ status: 415, message: '只接受 JPEG、PNG、WebP 圖片', requestId: 'req-415' })
  })

  it('圖片損壞等欄位錯誤比概括訊息優先顯示', async () => {
    replies.push({
      status: 422,
      body: { error: { code: 'VALIDATION_ERROR', message: '上傳失敗', fieldErrors: { file: ['圖片損壞或不完整'] }, requestId: 'req-422' } },
    })
    const error: unknown = await uploadMediaFile(file(), () => undefined).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'VALIDATION_ERROR', message: '圖片損壞或不完整', requestId: 'req-422' })
  })

  it('成功卻缺少必要欄位時視為回應格式錯誤', async () => {
    replies.push({ status: 201, body: { data: { media: { id: 1 }, duplicate: 'no' } } })
    await expect(uploadMediaFile(file(), () => undefined)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('上傳連線中斷時丟出 NetworkError；取不到 token 時同樣回報', async () => {
    replies.push({ status: 0, networkError: true })
    await expect(uploadMediaFile(file(), () => undefined)).rejects.toBeInstanceOf(NetworkError)

    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    await expect(uploadMediaFile(file(), () => undefined)).rejects.toBeInstanceOf(NetworkError)
  })

  it('登入過期時取 token 就失敗（401），不會送出檔案', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: '請先登入' } }), { status: 401 }))
    await expect(uploadMediaFile(file(), () => undefined)).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
    expect(sent).toHaveLength(0)
  })

  it('取消上傳時以 AbortError 結束', async () => {
    const controller = new AbortController()
    // 不安排回應：請求會停在進行中，直到被取消
    const pending = uploadMediaFile(file(), () => undefined, controller.signal)
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
