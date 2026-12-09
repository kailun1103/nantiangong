import { Link } from 'react-router'
import { SearchX } from 'lucide-react'
import StatePanel from './StatePanel'

interface Props {
  /** 整頁只有這個狀態時傳 'h1' */
  headingLevel?: 'h1' | 'h2' | 'p'
  title?: string
  message?: string
  backTo?: string
  backLabel?: string
}

/** 找不到資料或頁面（404） */
export default function NotFoundState({
  title = '找不到這筆資料',
  message = '資料可能已被刪除，或網址有誤。',
  backTo = '/admin',
  backLabel = '回到工作總覽',
  headingLevel,
}: Props) {
  return (
    <StatePanel
      headingLevel={headingLevel}
      icon={<SearchX size={28} />}
      title={title}
      actions={
        <Link to={backTo} className="btn btn-outline btn-sm">
          {backLabel}
        </Link>
      }
    >
      <p>{message}</p>
    </StatePanel>
  )
}
