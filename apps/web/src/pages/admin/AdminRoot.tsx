import { Outlet } from 'react-router'
import { PRIVATE_PAGE_HEADERS } from '../../lib/http'
import { adminMeta } from '../../lib/seo'
import ToastProvider from '../../components/admin/ui/ToastProvider'

/*
 * 所有 /admin/* 的共同外層：
 * - 回應 Cache-Control: no-store 與 X-Robots-Tag: noindex（子路由沒有自己的 headers 時沿用）；
 * - 直接渲染 robots meta（React 會放進 <head>），子頁覆寫 meta 也不會遺失 noindex；
 * - 提供操作結果通知，登入頁與後台之間切換時通知不會消失。
 * 子路由若自行輸出 headers，請合併 parentHeaders 以保留上述標頭。
 */

export function headers() {
  return PRIVATE_PAGE_HEADERS
}

export function meta() {
  return adminMeta()
}

export default function AdminRoot() {
  return (
    <ToastProvider>
      <meta name="robots" content="noindex, nofollow" />
      <div className="admin-root">
        <Outlet />
      </div>
    </ToastProvider>
  )
}
