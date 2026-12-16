import { useEffect, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import QueryState from '../../ui/QueryState'
import { isUnauthenticated } from '../../../../lib/api/errors'
import { useCurrentAdmin } from '../../../../hooks/admin/useCurrentAdmin'
import type { ContentListItem } from '../../../../hooks/admin/content/parse'
import {
  DISPLAY_ORDER,
  entryRefsOf,
  evaluatePlan,
  itemKey,
  type CheckState,
  type PlanEntry,
  type RunItem,
  type RunOutcome,
  type RunProgress,
} from '../../../../hooks/admin/content/publishPlan'
import { usePendingChanges, usePendingEntries, usePublishBatch, type PendingChanges } from '../../../../hooks/admin/content/usePendingChanges'
import { CONTENT_KIND_LABELS, kindFromApi } from '../../../../pages/admin/content/kinds'
import { useBottomBarScrollPadding } from '../ui/useBottomBarScrollPadding'
import PendingChangeCard, { type RunStatus } from './PendingChangeCard'
import PublishRunSummary from './PublishRunSummary'
import { pendingItemTitle } from './changeSummary'

const siteName = import.meta.env.VITE_PRIVATE_PREVIEW ? '私人預覽站' : '官網'

interface RunResult {
  outcomes: RunOutcome[]
  error: unknown
}

/**
 * 發布變更：列出所有改過、還沒發布的內容（依種類分組），預設全部勾選，一次依序發布。
 * 檢查沒通過的項目不能勾選並寫出原因；引用了同一批裡還沒上線的項目時，會和它一起發布。
 * 沒有發布權限的帳號（舊的一般管理員）只能查看。
 */
export default function PublishChangesPanel() {
  const admin = useCurrentAdmin()
  const canPublish = admin.role === 'SUPERVISOR'
  const pending = usePendingChanges()
  const [result, setResult] = useState<RunResult | null>(null)
  const summaryRef = useRef<HTMLHeadingElement>(null)

  // 發布完成：焦點移到結果，讀屏軟體會唸出成功與失敗的數量
  useEffect(() => {
    if (result) summaryRef.current?.focus()
  }, [result])

  function dismissResult() {
    setResult(null)
    // 關閉按鈕跟著消失，焦點移回主要內容，不掉到 body
    document.getElementById('admin-main')?.focus()
  }

  return (
    <>
      {!canPublish && (
        <p className="mb-4 border-l-2 border-gold bg-paper-2 px-4 py-3">這個帳號沒有發布權限：可以查看還沒發布的修改，但不能發布。</p>
      )}
      {result && <PublishRunSummary outcomes={result.outcomes} error={result.error} headingRef={summaryRef} onDismiss={dismissResult} />}
      <QueryState
        query={pending}
        isEmpty={(data) => data.items.length === 0}
        emptyTitle="全部已發布"
        emptyDescription={<p>目前沒有還沒發布的修改。在各內容頁修改之後，會出現在這裡等待發布。</p>}
        loadingLabel="正在找出還沒發布的修改…"
      >
        {(data) => (
          <PendingBoard
            data={data}
            canPublish={canPublish}
            lastOutcomes={result?.outcomes ?? null}
            onStart={() => setResult(null)}
            onFinished={setResult}
          />
        )}
      </QueryState>
    </>
  )
}

interface QueryLike<T> {
  data: T | undefined
  error: unknown
}

/** 單筆內容的引用（首頁精選、宮廟主祀）要看草稿內容才知道；多筆內容不引用其他內容 */
function needsRefs(item: ContentListItem): boolean {
  return item.apiKind === 'HOME' || item.apiKind === 'TEMPLE'
}

function planEntryOf(
  item: ContentListItem,
  detail: QueryLike<{ draft: Parameters<typeof entryRefsOf>[0] }>,
  check: QueryLike<{ ok: boolean; unchanged: boolean; issues: Array<{ path: string; category: string; message: string }> }>,
): PlanEntry {
  let state: CheckState = { state: 'checking' }
  if (check.data) state = { state: 'done', issues: check.data.issues, unchanged: check.data.unchanged }
  else if (check.error) state = { state: 'failed', error: check.error }
  else if (needsRefs(item) && !detail.data && detail.error) state = { state: 'failed', error: detail.error }
  return {
    key: itemKey(item.apiKind, item.id),
    apiKind: item.apiKind,
    title: pendingItemTitle(item),
    published: item.status.published,
    category: item.category,
    refs: !needsRefs(item) ? [] : detail.data ? entryRefsOf(detail.data.draft) : null,
    check: state,
  }
}

function runStatusesOf(progress: RunProgress): Map<string, RunStatus> {
  const statuses = new Map<string, RunStatus>()
  for (const outcome of progress.outcomes) statuses.set(outcome.item.key, outcome.status)
  if (progress.current) statuses.set(progress.current.key, 'publishing')
  return statuses
}

interface BoardProps {
  data: PendingChanges
  canPublish: boolean
  /** 上一次發布的結果（結果關閉後為 null） */
  lastOutcomes: RunOutcome[] | null
  onStart: () => void
  onFinished: (result: RunResult) => void
}

function PendingBoard({ data, canPublish, lastOutcomes, onStart, onFinished }: BoardProps) {
  const { details, checks } = usePendingEntries(data.items, { checks: canPublish })
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(() => new Set())
  const [progress, setProgress] = useState<RunProgress | null>(null)
  const [queued, setQueued] = useState<ReadonlySet<string>>(() => new Set())
  const latestOutcomes = useRef<RunOutcome[]>([])
  const batch = usePublishBatch()
  const barRef = useRef<HTMLDivElement>(null)
  useBottomBarScrollPadding(barRef)

  const entries = data.items.map((item, index) => planEntryOf(item, details[index], checks[index]))
  const unavailable = new Map(data.withdrawn.map((item) => [itemKey(item.apiKind, item.id), { apiKind: item.apiKind, title: pendingItemTitle(item) }]))
  const plan = canPublish ? evaluatePlan(entries, unticked, unavailable) : null
  const running = progress !== null

  const states = entries.map((entry) => plan?.evaluations.get(entry.key)?.state)
  const readyCount = states.filter((state) => state === 'ready').length
  const blockedCount = states.filter((state) => state === 'blocked' || state === 'check-failed').length
  const checkingCount = states.filter((state) => state === 'checking').length
  const selectedCount = plan?.selected.size ?? 0

  const lastStatuses = new Map<string, RunStatus>(lastOutcomes?.map((outcome) => [outcome.item.key, outcome.status]) ?? [])
  const currentStatuses = progress ? runStatusesOf(progress) : null
  const runStatusOf = (key: string): RunStatus | null =>
    currentStatuses ? (currentStatuses.get(key) ?? (queued.has(key) ? 'queued' : null)) : (lastStatuses.get(key) ?? null)

  function toggle(key: string, checked: boolean) {
    setUnticked((previous) => {
      const next = new Set(previous)
      if (checked) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function publishSelected() {
    if (!plan) return
    const items: RunItem[] = data.items.flatMap((item, index) => {
      const entry = entries[index]
      const evaluation = plan.evaluations.get(entry.key)
      if (!plan.selected.has(entry.key) || evaluation?.state !== 'ready') return []
      return [{ key: entry.key, apiKind: item.apiKind, id: item.id, title: entry.title, expectedVersion: item.draftVersion, companions: evaluation.companions }]
    })
    if (!items.length) return
    onStart()
    latestOutcomes.current = []
    setQueued(new Set(items.map((item) => item.key)))
    setProgress({ done: 0, total: items.length, current: null, outcomes: [] })
    try {
      const outcomes = await batch.mutateAsync({
        items,
        onProgress: (next) => {
          latestOutcomes.current = next.outcomes
          setProgress(next)
        },
      })
      onFinished({ outcomes, error: null })
    } catch (error) {
      // 登入失效：共用處理會改顯示「登入已過期」；其他意外錯誤在結果裡說明，已完成的項目照列
      if (!isUnauthenticated(error)) onFinished({ outcomes: latestOutcomes.current, error })
    } finally {
      setProgress(null)
      setQueued(new Set())
    }
  }

  const groups = DISPLAY_ORDER.map((apiKind) => ({
    apiKind,
    rows: data.items.flatMap((item, index) => (item.apiKind === apiKind ? [{ item, index }] : [])),
  })).filter((group) => group.rows.length > 0)

  let statusText: string
  if (!canPublish) statusText = '這個帳號沒有發布權限'
  else if (progress) {
    const position = Math.min(progress.done + 1, progress.total)
    statusText = `正在發布第 ${position}／${progress.total} 項${progress.current ? `：「${progress.current.title}」` : ''}…`
  } else if (checkingCount > 0) statusText = `正在檢查 ${checkingCount} 項，完成後才能發布…`
  else statusText = `已勾選 ${selectedCount} 項${blockedCount > 0 ? `，另有 ${blockedCount} 項需要先處理` : ''}`

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <p className="text-ink-soft">
          共 {data.items.length} 項修改還沒發布到{siteName}
          {canPublish && `：可以發布 ${readyCount} 項${blockedCount > 0 ? `、需要先處理 ${blockedCount} 項` : ''}${checkingCount > 0 ? `、檢查中 ${checkingCount} 項` : ''}`}。
        </p>
        {canPublish && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setUnticked(new Set())} disabled={running} className="btn btn-outline btn-sm">
              全部勾選
            </button>
            <button type="button" onClick={() => setUnticked(new Set(entries.map((entry) => entry.key)))} disabled={running} className="btn btn-outline btn-sm">
              全部取消
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-8">
        {groups.map(({ apiKind, rows }) => (
          <section key={apiKind} aria-labelledby={`publish-group-${apiKind}`} className="flex flex-col gap-3">
            <h2 id={`publish-group-${apiKind}`} className="text-xl tracking-[0.06em]">
              {CONTENT_KIND_LABELS[kindFromApi(apiKind)]}
              <span className="ml-2 text-base text-ink-muted">{rows.length} 項</span>
            </h2>
            <ul className="flex flex-col gap-3">
              {rows.map(({ item, index }) => {
                const entry = entries[index]
                return (
                  <PendingChangeCard
                    key={entry.key}
                    item={item}
                    title={entry.title}
                    detail={details[index]}
                    evaluation={plan?.evaluations.get(entry.key)}
                    // 預設全部勾選：還在檢查的項目先顯示為勾選（停用），檢查沒通過才取消
                    selected={
                      (plan?.selected.has(entry.key) ?? false) || (plan?.evaluations.get(entry.key)?.state === 'checking' && !unticked.has(entry.key))
                    }
                    onToggle={(checked) => toggle(entry.key, checked)}
                    onRetryCheck={() => {
                      void checks[index].refetch()
                      if (details[index].error) void details[index].refetch()
                    }}
                    locked={running}
                    runStatus={runStatusOf(entry.key)}
                  />
                )
              })}
            </ul>
          </section>
        ))}
      </div>

      {/* 固定在底部的發布列：捲到哪裡都能看到勾選數量與發布按鈕 */}
      <div
        ref={barRef}
        className="sticky bottom-0 z-20 -mx-4 mt-8 flex flex-col gap-2 border-t border-line bg-paper/95 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] backdrop-blur sm:flex-row sm:items-center sm:justify-between md:-mx-8 md:px-8"
      >
        <p role="status" className="text-[0.9375rem] text-ink-soft">
          {statusText}
        </p>
        <button
          type="button"
          onClick={() => void publishSelected()}
          disabled={!canPublish || running || checkingCount > 0 || selectedCount === 0}
          aria-busy={running}
          className="btn btn-primary btn-sm shrink-0"
        >
          <Upload size={16} aria-hidden="true" />
          {running ? '發布中…' : canPublish ? `發布勾選的 ${selectedCount} 項` : '發布勾選的項目'}
        </button>
      </div>
    </div>
  )
}
