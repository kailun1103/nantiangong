import { route, type RouteConfigEntry } from '@react-router/dev/routes'

/* preview 領域路由（路徑相對於 /admin，檔案路徑相對於 src）；在登入閘門內，但不套後台側欄 */

export const previewRoutes: RouteConfigEntry[] = [route('preview/:kind/:id', 'pages/admin/preview/PreviewPage.tsx')]
