import { NavLink } from 'react-router'
import { CircleCheck, Upload } from 'lucide-react'
import { usePendingChangeCount } from '../../../../hooks/admin/content/usePendingChanges'

const PUBLISH_CHANGES_PATH = '/admin/publish'

interface Props {
  /** 手機頂列：空間小，不顯示圖示 */
  compact?: boolean
}

/**
 * 後台頂列的「發布變更」：顯示還沒發布的修改數量，點了到發布變更頁。
 * 沒有待發布的修改時改為安靜的「全部已發布」；數量還在載入或載入失敗時只顯示按鈕，不顯示數字。
 */
export default function PendingChangesButton({ compact = false }: Props) {
  const count = usePendingChangeCount()

  if (count === 0) {
    return (
      <NavLink
        to={PUBLISH_CHANGES_PATH}
        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 px-1 text-[0.9375rem] whitespace-nowrap text-ink-soft hover:text-vermilion aria-[current=page]:text-vermilion"
      >
        <CircleCheck size={16} aria-hidden="true" className="text-[#3d6b47]" />
        全部已發布
      </NavLink>
    )
  }

  return (
    <NavLink
      to={PUBLISH_CHANGES_PATH}
      className={`group btn btn-line btn-sm shrink-0 whitespace-nowrap ${compact ? 'gap-1.5 px-2.5' : ''} aria-[current=page]:bg-vermilion aria-[current=page]:text-white`}
    >
      {!compact && <Upload size={16} aria-hidden="true" />}
      發布變更
      {count !== undefined && (
        <>
          <span
            aria-hidden="true"
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-vermilion px-1.5 text-sm leading-none tracking-normal text-white tabular-nums group-hover:bg-white group-hover:text-vermilion group-aria-[current=page]:bg-white group-aria-[current=page]:text-vermilion"
          >
            {count}
          </span>
          <span className="sr-only">（{count} 項還沒發布）</span>
        </>
      )}
    </NavLink>
  )
}
