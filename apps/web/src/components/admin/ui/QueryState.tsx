import type { ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { ApiError, getErrorMessage, isForbidden, isNotFound, isUnauthenticated } from '../../../lib/api/errors'
import ForbiddenState from './ForbiddenState'
import LoadingState from './LoadingState'
import NotFoundState from './NotFoundState'
import SessionExpired from './SessionExpired'
import StatePanel from './StatePanel'

/** TanStack Query 的 useQuery 結果符合此介面，可直接傳入 */
export interface QueryLike<T> {
  data: T | undefined
  error: unknown
  isFetching: boolean
  refetch: () => unknown
}

interface Props<T> {
  query: QueryLike<T>
  children: (data: T) => ReactNode
  /** 判斷資料是否為空（列表通常是 data.data.length === 0） */
  isEmpty?: (data: T) => boolean
  /** 目前是否有篩選條件；有的話空結果顯示「沒有符合篩選條件」 */
  filtered?: boolean
  onClearFilters?: () => void
  emptyTitle?: string
  emptyDescription?: ReactNode
  /** 無資料時的主要動作，例如「新增活動」 */
  emptyAction?: ReactNode
  loadingLabel?: string
  /** 404 時的返回位置 */
  notFound?: { title?: string; backTo: string; backLabel: string }
}

function ErrorPanel({ error, onRetry }: { error: unknown; onRetry: () => unknown }) {
  const requestId = error instanceof ApiError ? error.requestId : undefined
  return (
    <StatePanel
      role="alert"
      tone="danger"
      icon={<AlertTriangle size={28} />}
      title="資料載入失敗"
      actions={
        <button type="button" onClick={() => onRetry()} className="btn btn-primary btn-sm">
          <RefreshCw size={16} aria-hidden="true" />
          重新載入
        </button>
      }
    >
      <p>{getErrorMessage(error)}</p>
      {requestId && <p className="mt-1 text-sm text-ink-muted">錯誤代碼：{requestId}（回報問題時請提供）</p>}
    </StatePanel>
  )
}

/**
 * 查詢狀態的統一呈現：初次載入、背景更新、無資料、篩選無結果、錯誤與重試，
 * 以及 401／403／404 各自的畫面。只有資料存在時才呼叫 children。
 */
export default function QueryState<T>({
  query,
  children,
  isEmpty,
  filtered = false,
  onClearFilters,
  emptyTitle = '目前沒有資料',
  emptyDescription,
  emptyAction,
  loadingLabel,
  notFound,
}: Props<T>) {
  const { data, error, isFetching, refetch } = query

  // 尚無資料：失敗顯示對應狀態，否則是初次載入（停用中的查詢也視為等待條件）
  if (data === undefined) {
    if (error) {
      if (isUnauthenticated(error)) return <SessionExpired />
      if (isForbidden(error)) return <ForbiddenState />
      if (isNotFound(error)) return <NotFoundState {...notFound} />
      return <ErrorPanel error={error} onRetry={refetch} />
    }
    return <LoadingState label={loadingLabel} />
  }

  const empty = isEmpty?.(data) ?? false

  return (
    <div aria-busy={isFetching}>
      {/* 背景更新：保留舊資料並提示，失敗時說明目前顯示的是先前的內容 */}
      <div aria-live="polite" className="min-h-0">
        {error && !isUnauthenticated(error) ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
            <span>無法取得最新資料，目前顯示的是先前載入的內容。{getErrorMessage(error)}</span>
            <button type="button" onClick={() => refetch()} className="btn btn-outline btn-sm">
              重試
            </button>
          </div>
        ) : isFetching ? (
          <p className="mb-3 flex items-center gap-2 text-sm text-ink-muted">
            <RefreshCw size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            正在更新…
          </p>
        ) : null}
      </div>

      {empty ? (
        filtered ? (
          <StatePanel
            role="status"
            title="沒有符合篩選條件的資料"
            actions={
              onClearFilters && (
                <button type="button" onClick={onClearFilters} className="btn btn-outline btn-sm">
                  清除篩選條件
                </button>
              )
            }
          >
            <p>請調整或清除篩選條件後再查看。</p>
          </StatePanel>
        ) : (
          <StatePanel role="status" title={emptyTitle} actions={emptyAction}>
            {emptyDescription}
          </StatePanel>
        )
      ) : (
        children(data)
      )}
    </div>
  )
}
