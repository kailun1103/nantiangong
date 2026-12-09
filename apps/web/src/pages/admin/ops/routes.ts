import { route, type RouteConfigEntry } from '@react-router/dev/routes'

/* ops 領域路由（路徑相對於 /admin，檔案路徑相對於 src）；本領域可自行增加子路由 */

export const adminRoutes: RouteConfigEntry[] = [
  route('audit', 'pages/admin/ops/AuditPage.tsx'),
  route('maintenance', 'pages/admin/ops/MaintenancePage.tsx'),
]
