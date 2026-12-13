import { useSyncExternalStore } from 'react'

/*
 * 頁面是否已由 React 接手（hydration 完成）。
 * 伺服器先畫出的表單在 JS 載入完成前就能操作；這時送出會走瀏覽器預設的送出方式（沒寫 method 時是 GET，
 * 欄位值會變成網址的一部分），所以送出鈕要等 React 接手後才啟用。
 *
 * 以 useSyncExternalStore 判斷：伺服器輸出與 hydration 期間用 getServerSnapshot（false），與伺服器輸出一致；
 * 接手完成後 React 改用 getSnapshot（true）並重新 render。瀏覽器端換頁直接掛上的元件第一次 render 就是 true，
 * 不會閃一下「載入中」。
 */

function subscribe(): () => void {
  // 值在接手後就不再改變，不需要訂閱任何事件
  return () => undefined
}

function readClient(): boolean {
  return true
}

function readServer(): boolean {
  return false
}

export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, readClient, readServer)
}
