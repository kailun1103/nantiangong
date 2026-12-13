import { useState, type FormEvent } from 'react'
import { AlertTriangle, MailPlus, Search } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import { getErrorMessage, isApiError } from '../../../lib/api/errors'
import { ROLE_LABELS } from '../../../lib/auth'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import type { AdminUser, AdminUserListQuery } from '../../../hooks/admin/accounts/api'
import {
  useAdminUserList,
  useResendInvite,
  useRevokeSessions,
  useUpdateAdminUser,
} from '../../../hooks/admin/accounts/useAdminUsers'
import RequireRole from '../../../components/admin/RequireRole'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import ConfirmDialog from '../../../components/admin/ui/ConfirmDialog'
import DataTable, { type DataTableColumn } from '../../../components/admin/ui/DataTable'
import Pagination from '../../../components/admin/ui/Pagination'
import QueryState from '../../../components/admin/ui/QueryState'
import StatusBadge from '../../../components/admin/ui/StatusBadge'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import type { ListParamsConfig } from '../../../components/admin/ui/listParams'
import { useListParams } from '../../../components/admin/ui/useListParams'
import { useToast } from '../../../components/admin/ui/useToast'
import EditUserDialog from '../../../components/admin/accounts/EditUserDialog'
import InviteDialog from '../../../components/admin/accounts/InviteDialog'
import { invitationSummary, isAdminRole, isAdminStatus, ROLE_OPTIONS, STATUS_LABELS } from '../../../components/admin/accounts/labels'

export function meta() {
  return adminMeta('管理員帳號')
}

type FilterName = 'q' | 'role' | 'status'

const SORT_KEYS = ['createdAt', 'updatedAt', 'displayName', 'email'] as const
type SortKey = (typeof SORT_KEYS)[number]

const LIST_CONFIG = {
  filters: { q: '', role: '', status: '' },
  sortKeys: SORT_KEYS,
  defaultSort: { key: 'createdAt', direction: 'desc' },
} satisfies ListParamsConfig<FilterName>

function isSortKey(value: string): value is SortKey {
  return SORT_KEYS.some((key) => key === value)
}

type ConfirmAction = { kind: 'disable' | 'enable' | 'revoke'; user: AdminUser }
type EditAction = { mode: 'role' | 'displayName'; user: AdminUser }

/** 列內按鈕：可存取名稱帶 Email，讀屏軟體與自動化測試都能分辨是哪一列 */
function RowButton({ label, email, onClick, disabled, tone = 'outline' }: { label: string; email: string; onClick: () => void; disabled?: boolean; tone?: 'outline' | 'danger' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`btn btn-sm ${tone === 'danger' ? 'btn-outline text-vermilion' : 'btn-outline'}`}
    >
      {label}
      <span className="sr-only"> {email}</span>
    </button>
  )
}

function UsersContent() {
  const me = useCurrentAdmin()
  const toast = useToast()
  const list = useListParams(LIST_CONFIG)
  const [searchText, setSearchText] = useState(list.filters.q)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteKey, setInviteKey] = useState(0)
  const [edit, setEdit] = useState<EditAction | null>(null)
  const [editKey, setEditKey] = useState(0)
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null)
  const [mailFailure, setMailFailure] = useState<{ email: string; message: string } | null>(null)

  const role = list.filters.role
  const status = list.filters.status
  const sortKey = list.sort && isSortKey(list.sort.key) ? list.sort.key : undefined
  const query: AdminUserListQuery = {
    page: list.page,
    pageSize: list.pageSize,
    ...(list.filters.q ? { q: list.filters.q } : {}),
    ...(isAdminRole(role) ? { role } : {}),
    ...(isAdminStatus(status) ? { status } : {}),
    ...(sortKey ? { sort: sortKey } : {}),
    ...(list.sort ? { order: list.sort.direction } : {}),
  }
  const users = useAdminUserList(query)
  const update = useUpdateAdminUser()
  const resend = useResendInvite()
  const revoke = useRevokeSessions()

  function openEdit(action: EditAction) {
    setEditKey((key) => key + 1)
    setEdit(action)
  }

  function openConfirm(action: ConfirmAction) {
    update.reset()
    revoke.reset()
    setConfirm(action)
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault()
    list.setFilter('q', searchText)
  }

  function resendInvite(user: AdminUser) {
    resend.mutate(user.id, {
      onSuccess: () => {
        setMailFailure((current) => (current?.email === user.email ? null : current))
        toast.success('已重新寄送邀請', `${user.email} 會收到新的邀請連結，舊連結已失效。`)
      },
      onError: (error) => {
        if (isApiError(error) && error.code === 'MAIL_DELIVERY_FAILED') {
          setMailFailure({ email: user.email, message: error.message })
        }
        toast.error('重新寄送失敗', getErrorMessage(error))
      },
    })
  }

  function runConfirm() {
    if (!confirm) return
    const { kind, user } = confirm
    if (kind === 'revoke') {
      revoke.mutate(user.id, {
        onSuccess: () => {
          setConfirm(null)
          toast.success('已撤銷登入', `${user.displayName} 的所有裝置都已登出。`)
        },
      })
      return
    }
    update.mutate(
      { id: user.id, payload: { status: kind === 'disable' ? 'DISABLED' : 'ACTIVE' } },
      {
        onSuccess: (updated) => {
          setConfirm(null)
          if (kind === 'disable') toast.success('已停用帳號', `${updated.displayName} 已無法登入。`)
          else if (updated.status === 'INVITED') toast.success('已重新啟用', '此帳號尚未設定密碼，請重新寄送邀請。')
          else toast.success('已重新啟用帳號', `${updated.displayName} 可以再次登入。`)
        },
      },
    )
  }

  const columns: DataTableColumn<AdminUser>[] = [
    {
      key: 'account',
      header: '帳號',
      sortKey: 'displayName',
      className: 'min-w-[12rem]',
      cell: (user) => (
        <div className="min-w-0">
          <p className="font-medium break-words">
            {user.displayName}
            {user.id === me.id && <span className="ml-1 text-sm font-normal text-ink-muted">（您）</span>}
          </p>
          <p className="text-[0.9375rem] break-all text-ink-soft">{user.email}</p>
        </div>
      ),
    },
    { key: 'role', header: '角色', className: 'whitespace-nowrap', cell: (user) => ROLE_LABELS[user.role] },
    {
      key: 'status',
      header: '狀態',
      cell: (user) => {
        const summary = invitationSummary(user)
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge tone={STATUS_LABELS[user.status].tone}>{STATUS_LABELS[user.status].label}</StatusBadge>
            {summary && <StatusBadge tone={summary.tone}>{summary.label}</StatusBadge>}
            {summary && user.invitation && (
              <span className="text-sm whitespace-nowrap text-ink-muted">
                {user.invitation.expired ? '已於' : '有效至'} {formatAdminDateTime(user.invitation.expiresAt)}
                {user.invitation.expired && ' 到期'}
              </span>
            )}
          </div>
        )
      },
    },
    {
      key: 'updatedAt',
      header: '最後更新',
      sortKey: 'updatedAt',
      cell: (user) => <span className="text-[0.9375rem] whitespace-nowrap">{formatAdminDateTime(user.updatedAt)}</span>,
    },
    {
      // 操作按鈕較多，放在可換行的欄位內，避免桌面表格橫向捲動
      key: 'actions',
      header: '操作',
      className: 'w-[15rem]',
      cell: (user) => <div className="flex flex-wrap gap-2">{rowActions(user)}</div>,
    },
  ]

  function rowActions(user: AdminUser) {
    const isSelf = user.id === me.id
    const resending = resend.isPending && resend.variables === user.id
    return (
      <>
        <RowButton label="編輯名稱" email={user.email} onClick={() => openEdit({ mode: 'displayName', user })} />
        <RowButton label="變更角色" email={user.email} disabled={isSelf && import.meta.env.VITE_PRIVATE_PREVIEW} onClick={() => openEdit({ mode: 'role', user })} />
        {user.status === 'INVITED' && (
          <RowButton
            label={resending ? '寄送中…' : '重新寄送邀請'}
            email={user.email}
            onClick={() => resendInvite(user)}
            disabled={resending}
          />
        )}
        {user.status === 'ACTIVE' && !isSelf && !import.meta.env.VITE_PRIVATE_PREVIEW && (
          <RowButton label="撤銷登入" email={user.email} onClick={() => openConfirm({ kind: 'revoke', user })} />
        )}
        {user.status === 'DISABLED' ? (
          <RowButton label="重新啟用" email={user.email} onClick={() => openConfirm({ kind: 'enable', user })} />
        ) : (
          <RowButton label="停用" email={user.email} tone="danger" disabled={isSelf && import.meta.env.VITE_PRIVATE_PREVIEW} onClick={() => openConfirm({ kind: 'disable', user })} />
        )}
      </>
    )
  }

  const confirmText = confirm
    ? {
        disable: {
          title: `停用 ${confirm.user.displayName}？`,
          description:
            import.meta.env.VITE_PRIVATE_PREVIEW
              ? '此帳號將無法繼續使用預覽站。可由另一位主管重新啟用。'
              : confirm.user.id === me.id
              ? '停用自己的帳號後會立即登出，且無法再登入，需由其他主管重新啟用。'
              : '停用後此帳號立即登出且無法登入，尚未使用的邀請或重設連結也會失效。可隨時重新啟用。',
          confirmLabel: '停用',
          tone: 'danger' as const,
        },
        enable: {
          title: `重新啟用 ${confirm.user.displayName}？`,
          description: import.meta.env.VITE_PRIVATE_PREVIEW ? '重新啟用後，仍須通過 Cloudflare Access 驗證才能登入。' : '重新啟用後即可登入。若此帳號從未設定密碼，會回到「邀請中」，需重新寄送邀請。',
          confirmLabel: '重新啟用',
          tone: 'default' as const,
        },
        revoke: {
          title: `撤銷 ${confirm.user.displayName} 的登入？`,
          description: '此帳號在所有裝置上的登入都會立即失效，需要重新登入。帳號本身不受影響。',
          confirmLabel: '撤銷登入',
          tone: 'danger' as const,
        },
      }[confirm.kind]
    : null
  const confirmError = confirm?.kind === 'revoke' ? revoke.error : update.error
  const confirmPending = confirm?.kind === 'revoke' ? revoke.isPending : update.isPending

  return (
    <>
      <AdminPageHeader
        title="管理員帳號"
        description={import.meta.env.VITE_PRIVATE_PREVIEW
          ? '管理預覽站的現有帳號。可修改彼此的角色及啟用狀態，自己的權限請由另一位主管調整。'
          : '邀請新的管理員、調整角色與停用帳號。必須至少保留一位啟用中的主管。'}
        actions={!import.meta.env.VITE_PRIVATE_PREVIEW &&
          <button
            type="button"
            onClick={() => {
              setInviteKey((key) => key + 1)
              setInviteOpen(true)
            }}
            className="btn btn-primary btn-sm"
          >
            <MailPlus size={16} aria-hidden="true" />
            邀請管理員
          </button>
        }
      />

      {mailFailure && (
        <div role="alert" className="mb-6 flex flex-col gap-3 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft md:flex-row md:items-center md:justify-between">
          <p className="flex items-start gap-2">
            <AlertTriangle size={18} aria-hidden="true" className="mt-1 shrink-0 text-vermilion" />
            <span>
              寄給 {mailFailure.email} 的邀請信寄送失敗：{mailFailure.message}
            </span>
          </p>
          <button type="button" onClick={() => setMailFailure(null)} className="btn btn-outline btn-sm shrink-0">
            知道了
          </button>
        </div>
      )}

      <form onSubmit={submitSearch} className="mb-6 grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-end">
        <div>
          <label htmlFor="accounts-search" className="font-medium">
            搜尋姓名或 Email
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="accounts-search"
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="field min-w-0 flex-1"
            />
            <button type="submit" className="btn btn-outline btn-sm shrink-0">
              <Search size={16} aria-hidden="true" />
              搜尋
            </button>
          </div>
        </div>
        <div>
          <label htmlFor="accounts-role" className="font-medium">
            角色
          </label>
          <select id="accounts-role" value={role} onChange={(e) => list.setFilter('role', e.target.value)} className="field mt-2">
            <option value="">全部角色</option>
            {ROLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="accounts-status" className="font-medium">
            狀態
          </label>
          <select id="accounts-status" value={status} onChange={(e) => list.setFilter('status', e.target.value)} className="field mt-2">
            <option value="">全部狀態</option>
            {Object.entries(STATUS_LABELS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </form>

      <QueryState
        query={users}
        isEmpty={(data) => data.items.length === 0}
        filtered={list.hasActiveFilters}
        onClearFilters={() => {
          setSearchText('')
          list.clearFilters()
        }}
        emptyTitle="目前沒有帳號"
        loadingLabel="正在載入帳號…"
      >
        {(data) => (
          <>
            <DataTable
              caption="管理員帳號列表"
              columns={columns}
              rows={data.items}
              getRowKey={(user) => user.id}
              sort={list.sort}
              onSortChange={list.setSort}
            />
            <Pagination
              className="mt-4"
              page={list.page}
              pageSize={list.pageSize}
              total={data.total}
              onPageChange={list.setPage}
              onPageSizeChange={list.setPageSize}
            />
          </>
        )}
      </QueryState>

      <InviteDialog
        key={inviteKey}
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onInvited={(user) => {
          setInviteOpen(false)
          toast.success('已寄出邀請', `${user.email} 會收到 24 小時內有效的邀請連結。`)
        }}
        onMailFailed={(email, message) => {
          setInviteOpen(false)
          setMailFailure({ email, message })
        }}
      />

      <EditUserDialog
        key={editKey}
        mode={edit?.mode ?? 'displayName'}
        user={edit?.user ?? null}
        isSelf={edit?.user.id === me.id}
        onClose={() => setEdit(null)}
        onSaved={(updated) => {
          setEdit(null)
          toast.success(edit?.mode === 'role' ? '已變更角色' : '已更新顯示名稱', updated.displayName)
        }}
      />

      <ConfirmDialog
        open={confirm !== null}
        title={confirmText?.title ?? ''}
        description={confirmText?.description ?? ''}
        confirmLabel={confirmText?.confirmLabel ?? '確認'}
        tone={confirmText?.tone ?? 'default'}
        pending={confirmPending}
        error={confirmError ? getErrorMessage(confirmError) : undefined}
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      />
    </>
  )
}

export default function UsersPage() {
  return (
    <RequireRole roles={['SUPERVISOR']}>
      <UsersContent />
    </RequireRole>
  )
}
