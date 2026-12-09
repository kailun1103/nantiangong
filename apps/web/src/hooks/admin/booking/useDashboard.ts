import { useQuery } from '@tanstack/react-query'
import { fetchDashboard } from './api'
import { bookingKeys } from './keys'

/*
 * 工作總覽：GET /admin/dashboard 回傳預約與內容兩個區塊，各自帶 data 或 error，
 * 單一區塊失敗只在該區塊顯示錯誤。等待時間依資料時間即時計算，每分鐘背景更新一次。
 */
export function useDashboard() {
  return useQuery({
    queryKey: bookingKeys.dashboard,
    queryFn: ({ signal }) => fetchDashboard(signal),
    refetchInterval: 60_000,
  })
}
