import { Link } from 'react-router'
import { useMediaUsages } from '../../../hooks/admin/media/useMedia'
import QueryState from '../ui/QueryState'
import StatusBadge from '../ui/StatusBadge'
import { describeUsageField } from './mediaFormat'

/** 使用位置：引用這張照片的內容、欄位、草稿或版本、是否公開中，並連到編輯頁 */
export default function MediaUsages({ mediaId }: { mediaId: string }) {
  const usages = useMediaUsages(mediaId)
  return (
    <section aria-labelledby="media-usages-title" className="border border-line bg-paper p-4 md:p-5">
      <h2 id="media-usages-title" className="text-lg tracking-[0.06em]">
        使用位置
      </h2>
      <p className="mt-1 text-[0.9375rem] text-ink-muted">草稿、保留的版本與目前公開的版本都算使用中；使用中的照片不能移到回收桶。</p>
      <div className="mt-3">
        <QueryState
          query={usages}
          isEmpty={(data) => data.length === 0}
          emptyTitle="目前沒有內容使用這張照片"
          loadingLabel="正在載入使用位置…"
        >
          {(data) => (
            <ul className="divide-y divide-line border-y border-line">
              {data.map((usage) => (
                <li key={usage.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <p className="font-medium">
                      <Link to={usage.editPath} className="underline decoration-gold underline-offset-4 hover:text-vermilion">
                        {usage.entryTitle}
                      </Link>
                      {/* 首頁、宮廟等單筆內容的名稱就是種類名稱，不重複顯示 */}
                      {usage.kindLabel !== usage.entryTitle && <span className="ml-2 text-sm font-normal text-ink-muted">{usage.kindLabel}</span>}
                    </p>
                    <p className="text-sm break-all text-ink-muted">欄位：{describeUsageField(usage.kind, usage.fieldPath)}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {usage.scope === 'DRAFT' ? (
                      <StatusBadge tone="warning">草稿</StatusBadge>
                    ) : (
                      <StatusBadge tone="neutral">版本 {usage.revisionNo ?? ''}</StatusBadge>
                    )}
                    {usage.isPublished && <StatusBadge tone="success">公開中</StatusBadge>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </div>
    </section>
  )
}
