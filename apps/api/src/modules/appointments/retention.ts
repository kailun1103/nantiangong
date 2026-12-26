import { taipeiStartOfDay, taipeiToday } from '../../common/time/taipei-time'

// 預約個資的保存規則（官網隱私權告知第四項）；原站與 Cloudflare 預覽站共用。
// 修改年限時，apps/web/src/pages/PrivacyPage.tsx 的文字要一起改。
export const RETENTION_YEARS = 3

// 清除後填入姓名欄的文字（欄位不可為空，列表與匯出也看得出原因）；電話改為空字串
export const ERASED_NAME = '（個資已刪除）'
// 原 request_hash 由姓名、電話算出，可被反推，一併換掉
export const ERASED_HASH = 'erased'

// 預約結束時間早於此時間點的，個資已保存滿三年。例如台北 2029-12-27 起清除 2026-12-26 的預約
export function retentionCutoff(now: Date): Date {
  const [year, month, day] = taipeiToday(now).split('-')
  // 2 月 29 日往前三年沒有同一天，改用 2 月 28 日
  const safeDay = month === '02' && day === '29' ? '28' : day
  return taipeiStartOfDay(`${Number(year) - RETENTION_YEARS}-${month}-${safeDay}`)
}
