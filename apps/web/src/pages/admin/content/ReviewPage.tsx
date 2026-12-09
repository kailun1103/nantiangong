import { adminMeta } from '../../../lib/seo'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import ReviewQueue from '../../../components/admin/content/ReviewQueue'

export function meta() {
  return adminMeta('待審內容')
}

export default function ReviewPage() {
  const admin = useCurrentAdmin()
  return (
    <>
      <AdminPageHeader
        title="待審內容"
        description={
          admin.role === 'SUPERVISOR'
            ? '管理員送審的草稿。請先預覽或比對與公開版本的差異，確認後發布；發布前會再檢查必要欄位、圖片、引用與連結。'
            : '已送審、等待主管發布的草稿。送審後若再修改，需要回到編輯頁重新送審。'
        }
      />
      <ReviewQueue />
    </>
  )
}
