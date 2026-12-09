import { createServerApiClient } from '../../lib/api/client.server'
import { unwrap } from '../../lib/api/result'
import { toBookableServices, type BookableService } from './api'

/*
 * 預約頁 SSR 先取得可預約服務，讓首次畫面直接是服務清單：
 * 不再先輸出「正在載入」再換成清單，避免版面位移（CLS），也讓沒有 JS 時看得到服務。
 * 取不到（API 暫停、網路錯誤）時回 null，不讓整頁變成錯誤頁：瀏覽器端會自行重試，失敗時顯示重新載入與聯絡方式。
 * 名額與時段一律在瀏覽器端即時查詢，這裡只取服務清單。
 */
export async function loadBookableServices(): Promise<BookableService[] | null> {
  try {
    const body = await unwrap(createServerApiClient().GET('/api/v1/public/services'))
    return toBookableServices(body.data)
  } catch {
    return null
  }
}
