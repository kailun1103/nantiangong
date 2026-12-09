import { readResponseBody, toApiError, toTransportError } from '../../../lib/api/errors'

/*
 * 下載檔案（CSV 匯出）。lib/api 的 client 只處理 JSON，這裡補上取得檔案內容的 GET（GET 不需要 CSRF token）：
 * 失敗時與其他請求一樣丟出 ApiError／NetworkError，成功才觸發瀏覽器下載，不先開新頁面。
 */

export interface DownloadedFile {
  blob: Blob
  filename: string
}

/** 從 Content-Disposition 取檔名（支援 filename*=UTF-8''…） */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback
  const encoded = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(header)
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, ''))
    } catch {
      // 編碼錯誤時改用一般 filename
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header)
  return plain ? plain[1].trim() : fallback
}

export async function fetchFile(path: string, query: Record<string, string | number>, fallbackName: string): Promise<DownloadedFile> {
  const url = new URL(path, window.location.origin)
  for (const [key, value] of Object.entries(query)) {
    if (value !== '') url.searchParams.set(key, String(value))
  }
  let response: Response
  try {
    response = await fetch(url, { method: 'GET', credentials: 'same-origin', headers: { Accept: 'text/csv' } })
  } catch (error) {
    throw toTransportError(error)
  }
  if (!response.ok) throw toApiError(response, await readResponseBody(response))
  const blob = await response.blob()
  return { blob, filename: filenameFromDisposition(response.headers.get('content-disposition'), fallbackName) }
}

/** 觸發瀏覽器下載；完成後釋放暫存網址 */
export function saveFile({ blob, filename }: DownloadedFile): void {
  const href = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}
