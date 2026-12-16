import { adminMeta } from '../../../lib/seo'
import { Workspace } from '../../../components/admin/booking/calendar/Workspace'

export function meta() {
  return adminMeta('時段設定')
}

/** 時段設定：行事曆工作區（日曆＋右側編輯區），狀態放在網址上 */
export default function SlotsPage() {
  return <Workspace />
}
