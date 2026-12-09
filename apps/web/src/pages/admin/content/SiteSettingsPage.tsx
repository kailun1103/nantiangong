import { adminMeta } from '../../../lib/seo'
import ContentEntryScreen from '../../../components/admin/content/ContentEntryScreen'

/* 單筆內容：直接進固定 entry 的編輯頁，不能新增、下架或封存 */

export function meta() {
  return adminMeta('網站資訊與 SEO')
}

export default function SiteSettingsPage() {
  return <ContentEntryScreen apiKind="SITE_SETTINGS" id="singleton" notFound={{ backTo: '/admin', backLabel: '回到後台首頁' }} />
}
