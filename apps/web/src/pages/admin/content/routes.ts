import { route, type RouteConfigEntry } from '@react-router/dev/routes'
import { CONTENT_KINDS, SINGLETON_KINDS } from './kinds'

/*
 * content 領域路由（路徑相對於 /admin，檔案路徑相對於 src）；本領域可自行增加子路由。
 * 四種多筆內容共用列表／新增／編輯／版本頁，同一檔案用於多個路由時需給不同 id。
 * 單筆內容（首頁、宮廟、網站設定）直接進固定 entry 的編輯頁，另有版本頁。
 */

const kindRoutes = CONTENT_KINDS.flatMap((kind) => [
  route(`content/${kind}`, 'pages/admin/content/ContentListPage.tsx', { id: `admin-content-${kind}-list` }),
  route(`content/${kind}/new`, 'pages/admin/content/ContentNewPage.tsx', { id: `admin-content-${kind}-new` }),
  route(`content/${kind}/:id`, 'pages/admin/content/ContentEditPage.tsx', { id: `admin-content-${kind}-edit` }),
  route(`content/${kind}/:id/revisions`, 'pages/admin/content/ContentRevisionsPage.tsx', { id: `admin-content-${kind}-revisions` }),
])

const singletonRevisionRoutes = SINGLETON_KINDS.map((kind) =>
  route(`content/${kind}/revisions`, 'pages/admin/content/ContentRevisionsPage.tsx', { id: `admin-content-${kind}-revisions` }),
)

export const adminRoutes: RouteConfigEntry[] = [
  route('content/home', 'pages/admin/content/HomeContentPage.tsx'),
  route('content/temple', 'pages/admin/content/TempleContentPage.tsx'),
  route('content/site-settings', 'pages/admin/content/SiteSettingsPage.tsx'),
  ...singletonRevisionRoutes,
  ...kindRoutes,
  route('publish', 'pages/admin/content/PublishChangesPage.tsx'),
  // 舊的「待審內容」網址：轉到發布變更
  route('review', 'pages/admin/content/ReviewPage.tsx'),
]
