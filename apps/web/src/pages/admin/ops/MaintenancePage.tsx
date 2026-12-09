import { Copy } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import type { MaintenanceRun, MaintenanceRunQuery } from '../../../hooks/admin/ops/api'
import { useMaintenanceRuns } from '../../../hooks/admin/ops/useOps'
import RequireRole from '../../../components/admin/RequireRole'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import DataTable, { type DataTableColumn } from '../../../components/admin/ui/DataTable'
import Pagination from '../../../components/admin/ui/Pagination'
import QueryState from '../../../components/admin/ui/QueryState'
import StatusBadge from '../../../components/admin/ui/StatusBadge'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import type { ListParamsConfig } from '../../../components/admin/ui/listParams'
import { useListParams } from '../../../components/admin/ui/useListParams'
import { useToast } from '../../../components/admin/ui/useToast'
import MaintenanceGuide from '../../../components/admin/ops/MaintenanceGuide'
import {
  describeSummary,
  formatDuration,
  isMaintenanceKind,
  MAINTENANCE_KIND_LABELS,
  MAINTENANCE_KINDS,
  restoreCommand,
  runStatus,
} from '../../../components/admin/ops/maintenanceFormat'

export function meta() {
  return adminMeta('維護與備份')
}

type FilterName = 'kind'

const LIST_CONFIG = { filters: { kind: '' } } satisfies ListParamsConfig<FilterName>

function BackupCell({ run }: { run: MaintenanceRun }) {
  const toast = useToast()
  if (!run.backupName) return <span className="text-ink-muted">—</span>
  const command = run.kind === 'BACKUP' && run.usable ? restoreCommand(run) : null

  async function copyCommand(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('已複製還原指令', '請在網站主機的終端機貼上執行。')
    } catch (error) {
      toast.error('無法複製', error instanceof Error ? `${error.message}；請手動選取指令。` : '請手動選取指令。')
    }
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <span className="break-all">{run.backupPath ?? run.backupName}</span>
      {run.kind === 'BACKUP' &&
        (run.usable ? (
          <StatusBadge tone="success">可用於還原</StatusBadge>
        ) : (
          <StatusBadge tone="muted">不可用</StatusBadge>
        ))}
      {command && (
        <button
          type="button"
          onClick={() => void copyCommand(command)}
          className="inline-flex min-h-8 items-center gap-1 text-sm text-ink-soft hover:text-vermilion"
        >
          <Copy size={14} aria-hidden="true" />
          複製還原指令
          <span className="sr-only">（{run.backupName}）</span>
        </button>
      )}
    </div>
  )
}

function ResultCell({ run }: { run: MaintenanceRun }) {
  const lines = describeSummary(run.summary)
  if (lines.length === 0 && !run.errorMessage) return <span className="text-ink-muted">—</span>
  return (
    <div className="grid gap-1 text-[0.9375rem]">
      {run.errorMessage && <p className="wrap-anywhere text-vermilion-deep">失敗原因：{run.errorMessage}</p>}
      {run.interrupted && <p className="text-vermilion-deep">作業已中斷（程序結束但未記錄結果），此紀錄不代表可用備份。</p>}
      {lines.length > 0 && (
        <dl className="grid gap-0.5">
          {lines.map((line) => (
            <div key={line.key} className="min-w-0">
              <dt className="inline text-ink-muted">{line.label}：</dt>
              <dd className="inline wrap-anywhere">{line.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function MaintenanceContent() {
  const list = useListParams(LIST_CONFIG)
  const kind = list.filters.kind
  const query: MaintenanceRunQuery = {
    page: list.page,
    pageSize: list.pageSize,
    ...(isMaintenanceKind(kind) ? { kind } : {}),
  }
  const runs = useMaintenanceRuns(query)

  const columns: DataTableColumn<MaintenanceRun>[] = [
    {
      key: 'kind',
      header: '作業',
      hideOnCard: true,
      cell: (run) => {
        const status = runStatus(run)
        return (
          <div className="flex flex-col items-start gap-1">
            <span className="font-medium">{MAINTENANCE_KIND_LABELS[run.kind]}</span>
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          </div>
        )
      },
    },
    {
      key: 'startedAt',
      header: '開始（台北）',
      hideOnCard: true,
      cell: (run) => (
        <time dateTime={run.startedAt} className="whitespace-nowrap tabular-nums">
          {formatAdminDateTime(run.startedAt)}
        </time>
      ),
    },
    { key: 'duration', header: '耗時', cell: (run) => formatDuration(run.durationMs) },
    { key: 'backup', header: '備份資料夾', cell: (run) => <BackupCell run={run} /> },
    { key: 'result', header: '結果', cell: (run) => <ResultCell run={run} /> },
    {
      key: 'initiatedBy',
      header: '執行者',
      cell: (run) => <span className="wrap-anywhere">{run.initiatedByUser?.displayName ?? run.initiatedBy}</span>,
    },
  ]

  return (
    <>
      <AdminPageHeader
        title="維護與備份"
        description="最近的備份、還原與素材匯入結果。實際作業由本機維護指令執行，操作方式見頁面下方說明。"
      />

      <div className="mb-6 max-w-xs">
        <label htmlFor="maintenance-kind" className="font-medium">
          作業種類
        </label>
        <select id="maintenance-kind" value={kind} onChange={(e) => list.setFilter('kind', e.target.value)} className="field mt-2">
          <option value="">全部作業</option>
          {MAINTENANCE_KINDS.map((value) => (
            <option key={value} value={value}>
              {MAINTENANCE_KIND_LABELS[value]}
            </option>
          ))}
        </select>
      </div>

      <QueryState
        query={runs}
        isEmpty={(data) => data.items.length === 0}
        filtered={list.hasActiveFilters}
        onClearFilters={list.clearFilters}
        emptyTitle="尚未有維護紀錄"
        emptyDescription={<p>執行第一次備份或素材匯入後，結果會出現在這裡。</p>}
        loadingLabel="正在載入維護紀錄…"
      >
        {(data) => (
          <>
            <DataTable
              caption="維護作業紀錄（由新到舊）"
              columns={columns}
              rows={data.items}
              getRowKey={(run) => run.id}
              cardTitle={(run) => (
                <span className="flex flex-col gap-1">
                  <span>
                    {MAINTENANCE_KIND_LABELS[run.kind]}・{runStatus(run).label}
                  </span>
                  <span className="text-sm font-normal text-ink-muted">{formatAdminDateTime(run.startedAt)}</span>
                </span>
              )}
            />
            <Pagination
              className="mt-6"
              page={list.page}
              pageSize={list.pageSize}
              total={data.total}
              onPageChange={list.setPage}
              onPageSizeChange={list.setPageSize}
            />
          </>
        )}
      </QueryState>

      <MaintenanceGuide />
    </>
  )
}

export default function MaintenancePage() {
  return (
    <RequireRole roles={['SUPERVISOR']}>
      <MaintenanceContent />
    </RequireRole>
  )
}
