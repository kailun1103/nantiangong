import { adminMeta } from '../../../lib/seo'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import PublishChangesPanel from '../../../components/admin/content/publish-all/PublishChangesPanel'

const siteName = import.meta.env.VITE_PRIVATE_PREVIEW ? '私人預覽站' : '官網'

export function meta() {
  return adminMeta('發布變更')
}

/** 發布變更：一次查看並發布所有還沒發布的修改（/admin/publish） */
export default function PublishChangesPage() {
  return (
    <>
      <AdminPageHeader
        title="發布變更"
        description={`這裡列出所有改過、還沒發布到${siteName}的內容，預設全部勾選。確認後按下方的「發布勾選的項目」，就會依序發布到${siteName}。有問題的項目不能勾選，請先按「去補上」處理。`}
      />
      <PublishChangesPanel />
    </>
  )
}
