/*
 * 伺服器端設定。檔名帶 .server，React Router 會阻止它被打包進瀏覽器端程式。
 * 每次呼叫才讀取，不在模組初始化時快取，測試與部署可以直接替換環境變數。
 */

import { previewRequest } from './preview-request.server'

type OriginVariable = 'APP_ORIGIN' | 'INTERNAL_API_ORIGIN'

function readOrigin(name: OriginVariable): string {
  const preview = previewRequest.getStore()
  if (preview) return preview.origin
  const raw = process.env[name]
  if (!raw) throw new Error(`缺少環境變數 ${name}，請在專案根目錄的 .env 設定`)
  let url: URL
  try {
    url = new URL(raw)
  } catch (cause) {
    throw new Error(`${name} 不是有效網址：${raw}`, { cause })
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${name} 只能設定 origin（例如 https://example.com），不可包含路徑或查詢字串：${raw}`)
  }
  return url.origin
}

/** 對外網址：canonical、og:url、sitemap 使用，不可硬寫 localhost */
export function getAppOrigin(): string {
  return readOrigin('APP_ORIGIN')
}

/** SSR 呼叫 Nest API 的內部位址 */
export function getInternalApiOrigin(): string {
  return readOrigin('INTERNAL_API_ORIGIN')
}
