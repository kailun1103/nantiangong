/*
 * 登入狀態結束的通知：
 * - expired：任何私人請求收到 401（由 QueryClient 發出），後台閘門顯示「登入已過期」並導向登入頁；
 * - logout：使用者主動登出（由 useLogout 發出），閘門停止查詢目前帳號，交由登出流程導向登入頁。
 * 只在瀏覽器端的 effect 中訂閱，伺服器端不會累積監聽者。
 */

export type SessionEndReason = 'expired' | 'logout'

type Listener = (reason: SessionEndReason) => void

const listeners = new Set<Listener>()

export function onSessionEnded(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifySessionEnded(reason: SessionEndReason): void {
  for (const listener of listeners) listener(reason)
}
