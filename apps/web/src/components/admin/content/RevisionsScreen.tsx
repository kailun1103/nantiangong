import { useId, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Eye, GitCompare, RotateCcw } from 'lucide-react'
import AdminPageHeader from '../ui/AdminPageHeader'
import ConfirmDialog from '../ui/ConfirmDialog'
import DataTable, { type DataTableColumn } from '../ui/DataTable'
import LoadingState from '../ui/LoadingState'
import Pagination from '../ui/Pagination'
import QueryState from '../ui/QueryState'
import StatusBadge from '../ui/StatusBadge'
import { formatAdminDateTime } from '../ui/format'
import { useListParams } from '../ui/useListParams'
import { useToast } from '../ui/useToast'
import { getErrorMessage, isForbidden } from '../../../lib/api/errors'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import { isEditConflict } from '../../../hooks/admin/content/errors'
import { REVISION_SOURCE_LABELS, type RevisionListItem } from '../../../hooks/admin/content/parse'
import { useContentEntry, useRestoreRevision, useRevision, useRevisions } from '../../../hooks/admin/content/useContent'
import { CONTENT_ITEM_LABELS, editPath, kindFromApi, previewPath, type ApiContentKind } from '../../../pages/admin/content/kinds'
import { KIND_DEFINITIONS } from './forms/definitions'
import type { ContentEntryView } from './model/entry'
import type { PayloadByApiKind } from './model/payloads'
import PayloadDiff from './ui/PayloadDiff'

interface Props<K extends ApiContentKind> {
  apiKind: K
  /** 內容 id；單筆種類用 'singleton' */
  id: string
}

const LIST_CONFIG = { filters: {} }

/** 版本紀錄：版本號、來源、建立者與時間；與目前草稿比對、預覽，主管可還原為新草稿 */
export default function RevisionsScreen<K extends ApiContentKind>({ apiKind, id }: Props<K>) {
  const query = useContentEntry(apiKind, id)
  const kind = kindFromApi(apiKind)
  return (
    <QueryState
      query={query}
      loadingLabel="正在載入內容…"
      notFound={{ title: '找不到這筆內容', backTo: '/admin', backLabel: '回到後台首頁' }}
    >
      {(entry) => <Revisions apiKind={apiKind} queryId={id} entry={entry} backTo={editPath(kind, entry.id)} />}
    </QueryState>
  )
}

function Revisions<K extends ApiContentKind>({
  apiKind,
  queryId,
  entry,
  backTo,
}: {
  apiKind: K
  queryId: string
  entry: ContentEntryView<PayloadByApiKind[K]>
  backTo: string
}) {
  const admin = useCurrentAdmin()
  const toast = useToast()
  const navigate = useNavigate()
  const panelId = useId()
  const list = useListParams(LIST_CONFIG)
  const revisions = useRevisions(apiKind, entry.id, list.page, list.pageSize)
  const [selected, setSelected] = useState<RevisionListItem | null>(null)
  const [restoring, setRestoring] = useState<RevisionListItem | null>(null)
  const [restoreError, setRestoreError] = useState<string | undefined>(undefined)
  const restore = useRestoreRevision(apiKind, queryId)
  const definition = KIND_DEFINITIONS[apiKind]
  const kind = entry.kind
  const itemLabel = CONTENT_ITEM_LABELS[kind]
  const isSupervisor = admin.role === 'SUPERVISOR'
  const title = definition.titleOf(entry.draft) || entry.title || `未命名${itemLabel}`

  async function confirmRestore() {
    if (!restoring) return
    setRestoreError(undefined)
    try {
      await restore.mutateAsync({ id: entry.id, expectedVersion: entry.draftVersion, revisionId: restoring.id })
      toast.success(`已將第 ${restoring.revisionNo} 版還原為新草稿`, '公開內容沒有改變；確認後請送審，由主管發布。')
      setRestoring(null)
      navigate(backTo)
    } catch (error) {
      if (isEditConflict(error)) setRestoreError('草稿剛被其他人更新，頁面已重新載入最新狀態，請再確認一次。')
      else if (isForbidden(error)) setRestoreError('還原版本限主管執行，您的帳號沒有權限。')
      else setRestoreError(getErrorMessage(error))
    }
  }

  const columns: DataTableColumn<RevisionListItem>[] = [
    {
      key: 'revisionNo',
      header: '版本',
      hideOnCard: true,
      cell: (row) => <span className="font-medium tabular-nums">第 {row.revisionNo} 版</span>,
    },
    {
      key: 'source',
      header: '來源',
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          {REVISION_SOURCE_LABELS[row.source]}
          {row.isPublished && <StatusBadge tone="success">目前公開版本</StatusBadge>}
        </span>
      ),
    },
    { key: 'title', header: '當時標題', cell: (row) => row.title || '—' },
    { key: 'createdBy', header: '建立者', cell: (row) => row.createdByName ?? '系統' },
    { key: 'createdAt', header: '時間', cell: (row) => <span className="text-ink-soft">{formatAdminDateTime(row.createdAt)}</span> },
  ]

  return (
    <>
      <AdminPageHeader
        title={`${title}・版本紀錄`}
        back={{ to: backTo, label: '回到編輯頁' }}
        description="明確儲存、送審、發布與發布排序都會留下版本。可與目前草稿比對、預覽當時的樣子；主管可以把舊版本還原為新草稿（公開內容不會立即改變）。"
      />

      <QueryState
        query={revisions}
        isEmpty={(data) => data.items.length === 0}
        emptyTitle="還沒有版本紀錄"
        emptyDescription={<p>在編輯頁按「儲存」、送審或發布後，會在這裡留下版本。</p>}
        loadingLabel="正在載入版本紀錄…"
      >
        {(data) => (
          <>
            <DataTable
              caption="版本紀錄"
              columns={columns}
              rows={data.items}
              getRowKey={(row) => row.id}
              cardTitle={(row) => `第 ${row.revisionNo} 版`}
              actions={(row) => (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(row)}
                    aria-pressed={selected?.id === row.id}
                    aria-controls={panelId}
                    className="btn btn-outline btn-sm"
                  >
                    <GitCompare size={16} aria-hidden="true" />
                    比對<span className="sr-only">第 {row.revisionNo} 版與目前草稿</span>
                  </button>
                  <a href={previewPath(kind, entry.id, row.id)} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
                    <Eye size={16} aria-hidden="true" />
                    預覽<span className="sr-only">第 {row.revisionNo} 版（另開分頁）</span>
                  </a>
                  {isSupervisor && !entry.status.archived && (
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreError(undefined)
                        setRestoring(row)
                      }}
                      className="btn btn-outline btn-sm"
                    >
                      <RotateCcw size={16} aria-hidden="true" />
                      還原為新草稿<span className="sr-only">（第 {row.revisionNo} 版）</span>
                    </button>
                  )}
                </div>
              )}
            />
            <Pagination page={list.page} pageSize={list.pageSize} total={data.total} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} className="mt-4" />
          </>
        )}
      </QueryState>

      {!isSupervisor && <p className="mt-4 text-[0.9375rem] text-ink-muted">還原舊版本限主管執行；需要時請聯絡主管。</p>}
      {isSupervisor && entry.status.archived && <p className="mt-4 text-[0.9375rem] text-ink-muted">已封存的內容需先解除封存才能還原版本。</p>}

      <section id={panelId} aria-live="polite" className="mt-8">
        {selected && <RevisionCompare apiKind={apiKind} entry={entry} revision={selected} onClose={() => setSelected(null)} />}
      </section>

      <ConfirmDialog
        open={restoring !== null}
        title={restoring ? `把第 ${restoring.revisionNo} 版還原為新草稿？` : '還原版本'}
        description={
          <>
            目前草稿會被第 {restoring?.revisionNo} 版的內容取代，官網的公開內容不會改變；還原後需送審並發布才會公開。
            目前草稿若有未建立版本的修改，還原後無法從版本紀錄找回，需要的話請先在編輯頁按「儲存」。
          </>
        }
        confirmLabel="還原為新草稿"
        tone="danger"
        pending={restore.isPending}
        error={restoreError}
        onConfirm={() => void confirmRestore()}
        onCancel={() => setRestoring(null)}
      />
    </>
  )
}

function RevisionCompare<K extends ApiContentKind>({
  apiKind,
  entry,
  revision,
  onClose,
}: {
  apiKind: K
  entry: ContentEntryView<PayloadByApiKind[K]>
  revision: RevisionListItem
  onClose: () => void
}) {
  const detail = useRevision(apiKind, entry.id, revision.id)
  const labels = KIND_DEFINITIONS[apiKind].fieldLabels
  return (
    <div className="border border-line bg-white px-4 py-5 md:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-[0.04em]">第 {revision.revisionNo} 版與目前草稿的差異</h2>
        <div className="flex flex-wrap gap-2">
          <Link to={editPath(entry.kind, entry.id)} className="btn btn-outline btn-sm">
            回到編輯頁
          </Link>
          <button type="button" onClick={onClose} className="btn btn-outline btn-sm">
            關閉比對
          </button>
        </div>
      </div>
      <div className="mt-4">
        <QueryState query={detail} loadingLabel="正在載入版本內容…">
          {(data) => (
            <PayloadDiff
              before={data.payload}
              after={entry.draft}
              labels={labels}
              beforeLabel={`第 ${revision.revisionNo} 版`}
              afterLabel="目前草稿"
              emptyText="內容相同：這個版本與目前草稿一致。"
            />
          )}
        </QueryState>
      </div>
      {detail.isFetching && !detail.data && <LoadingState label="正在載入版本內容…" className="min-h-12" />}
    </div>
  )
}
