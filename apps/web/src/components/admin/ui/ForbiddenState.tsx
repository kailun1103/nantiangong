import { Link } from 'react-router'
import { ShieldAlert } from 'lucide-react'
import StatePanel from './StatePanel'

interface Props {
  /** 整頁只有這個狀態時傳 'h1' */
  headingLevel?: 'h1' | 'h2' | 'p'
  title?: string
  message?: string
}

/** 無權限（403 或角色不符）：明確說明原因，不顯示空白頁 */
export default function ForbiddenState({
  title = '沒有權限查看這個頁面',
  message = '這項功能限主管使用。如需使用，請洽主管調整帳號權限。',
  headingLevel,
}: Props) {
  return (
    <StatePanel
      headingLevel={headingLevel}
      icon={<ShieldAlert size={28} />}
      title={title}
      actions={
        <Link to="/admin" className="btn btn-outline btn-sm">
          回到工作總覽
        </Link>
      }
    >
      <p>{message}</p>
    </StatePanel>
  )
}
