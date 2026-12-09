import { index, layout, prefix, route, type RouteConfig } from '@react-router/dev/routes'
import { adminRoutes as accountsRoutes, guestRoutes as accountsGuestRoutes } from './pages/admin/accounts/routes'
import { adminRoutes as bookingRoutes } from './pages/admin/booking/routes'
import { adminRoutes as contentRoutes } from './pages/admin/content/routes'
import { adminRoutes as mediaRoutes } from './pages/admin/media/routes'
import { adminRoutes as opsRoutes } from './pages/admin/ops/routes'
import { previewRoutes } from './pages/admin/preview/routes'

/*
 * 路由總表。檔案路徑相對於 src（appDirectory）。
 * 後台各領域在 pages/admin/<領域>/routes.ts 維護自己的路由，這裡只負責組合與外框。
 */
export default [
  // 資源路由
  route('sitemap.xml', 'pages/SitemapRoute.ts'),
  route('robots.txt', 'pages/RobotsRoute.ts'),

  // 官網
  layout('components/layout/PublicLayout.tsx', [
    index('pages/HomePage.tsx'),
    route('about', 'pages/AboutPage.tsx'),
    route('services', 'pages/ServicesPage.tsx'),
    route('services/:slug', 'pages/ServiceDetailPage.tsx'),
    route('events', 'pages/EventsPage.tsx'),
    route('events/:slug', 'pages/EventDetailPage.tsx'),
    route('appointment', 'pages/AppointmentPage.tsx'),
    route('contact', 'pages/ContactPage.tsx'),
    route('privacy', 'pages/PrivacyPage.tsx'),
    route('*', 'pages/NotFoundPage.tsx'),
  ]),

  // 後台：共同外層（no-store、noindex、通知）
  ...prefix('admin', [
    layout('pages/admin/AdminRoot.tsx', [
      // 不需登入
      layout('pages/admin/AdminGuestShell.tsx', accountsGuestRoutes),
      // 需登入、以官網版面呈現的草稿預覽
      layout('pages/admin/AdminPreviewShell.tsx', previewRoutes),
      // 需登入、後台外框
      layout('pages/admin/AdminShell.tsx', [
        ...bookingRoutes,
        ...contentRoutes,
        ...mediaRoutes,
        ...opsRoutes,
        ...accountsRoutes,
        route('*', 'pages/admin/AdminNotFoundPage.tsx'),
      ]),
    ]),
  ]),
] satisfies RouteConfig
