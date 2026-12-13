import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { Archive, ArchiveRestore, EyeOff, Send, Upload } from 'lucide-react'
import ConfirmDialog from '../ui/ConfirmDialog'
import LoadingState from '../ui/LoadingState'
import type { AdminRole } from '../../../lib/auth'
import PublishDialog from './PublishDialog'
import { IssueList, LoadError } from './ui/IssueList'
import { issuesFromError, workflowErrorMessage, type PublishIssue } from './model/issues'
import type { FieldLabels } from './model/diff'
import type { EntryStatus } from './model/status'
import { CONTENT_LIMITS } from './model/limits'

const siteName = import.meta.env.VITE_PRIVATE_PREVIEW ? '私人預覽站' : '官網'

/** 發布前檢查（後端回傳） */
export interface PublishCheck {
  ok: boolean
  /** 草稿與公開版本相同 */
  unchanged: boolean
  issues: PublishIssue[]
}

/** 下架／封存的影響 */
export interface WithdrawImpact {
  /** 服務：未來有效預約數（待確認、已確認）；其他種類為 null */
  futureActiveAppointments: number | null
  /** 目前仍公開引用此內容、需先更新的來源 */
  references: Array<{ label: string; title: string; href?: string }>
}

interface Props {
  role: AdminRole
  /** 單筆內容（首頁、宮廟、網站設定）不能下架或封存 */
  singleton: boolean
  itemLabel: string
  status: EntryStatus
  draftVersion: number
  /** 不能操作的原因（例如版本衝突、尚未儲存成功）；有值時按鈕停用並顯示原因 */
  blockedReason?: string | null
  fieldLabels: FieldLabels
  /** 開啟發布對話框時向後端取得缺漏清單 */
  loadPublishCheck: () => Promise<PublishCheck>
  /** 開啟下架／封存對話框時取得影響 */
  loadImpact: () => Promise<WithdrawImpact>
  onSubmit: () => Promise<void>
  onPublish: () => Promise<void>
  onUnpublish: (reason: string, impact: WithdrawImpact | null) => Promise<void>
  onArchive: (reason: string, impact: WithdrawImpact | null) => Promise<void>
  onUnarchive: () => Promise<void>
  /**
   * 操作完成後觸發按鈕可能消失或停用（例如送審後變成停用的「已送審」、封存後「封存」不再出現），
   * 這時焦點移到這裡（需可聚焦，例如 tabIndex={-1} 的區塊標題），不讓焦點掉到 body。
   */
  fallbackFocusRef?: RefObject<HTMLElement | null>
}

type Action = 'submit' | 'publish' | 'unpublish' | 'archive' | 'unarchive'

/** 引用來源的顯示文字：後端的 label 多半已含來源名稱，沒有時才補上 */
function referenceText(reference: WithdrawImpact['references'][number]): string {
  return reference.title && !reference.label.includes(reference.title) ? `${reference.label}（${reference.title}）` : reference.label
}

type Loadable<T> = { state: 'loading' } | { state: 'ready'; data: T } | { state: 'error'; error: unknown }

function ImpactDescription({
  intro,
  impact,
  itemLabel,
  onRetry,
}: {
  intro: ReactNode
  impact: Loadable<WithdrawImpact>
  itemLabel: string
  onRetry: () => void
}) {
  return (
    <div className="flex flex-col gap-3">
      <p>{intro}</p>
      {impact.state === 'loading' && <LoadingState label="正在確認影響範圍…" className="min-h-12" />}
      {impact.state === 'error' && <LoadError error={impact.error} onRetry={onRetry} />}
      {!import.meta.env.VITE_PRIVATE_PREVIEW && impact.state === 'ready' && typeof impact.data.futureActiveAppointments === 'number' && (
        <p className={impact.data.futureActiveAppointments > 0 ? 'border-l-2 border-[#b07a1c] bg-[#fbf3e2] px-3 py-2' : ''}>
          {impact.data.futureActiveAppointments > 0
            ? `這個服務目前有 ${impact.data.futureActiveAppointments} 筆未來的有效預約（待確認或已確認）。操作後官網停止接受新申請，既有預約與名額紀錄會保留，請另行聯繫處理。`
            : '這個服務目前沒有未來的有效預約。操作後官網停止接受新申請。'}
        </p>
      )}
      {impact.state === 'ready' && impact.data.references.length > 0 && (
        <div className="border-l-2 border-vermilion bg-[#fbf0ee] px-3 py-2">
          <p>
            以下公開內容仍引用這個{itemLabel}
            ，請先改選其他項目並發布，否則無法完成：
          </p>
          <ul className="mt-1 list-disc pl-5">
            {impact.data.references.map((reference, index) => (
              <li key={index}>
                {reference.href ? (
                  <Link to={reference.href} className="text-vermilion underline underline-offset-4">
                    {referenceText(reference)}
                  </Link>
                ) : (
                  referenceText(reference)
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * 內容工作流程操作：送審、發布、下架、封存、解除封存。
 * 依角色顯示按鈕（主管操作不顯示給一般管理員）；後端仍會檢查，403 時顯示清楚訊息。
 */
export default function WorkflowActions({
  role,
  singleton,
  itemLabel,
  status,
  draftVersion,
  blockedReason,
  fieldLabels,
  loadPublishCheck,
  loadImpact,
  onSubmit,
  onPublish,
  onUnpublish,
  onArchive,
  onUnarchive,
  fallbackFocusRef,
}: Props) {
  const [open, setOpen] = useState<Action | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blockingIssues, setBlockingIssues] = useState<PublishIssue[] | null>(null)
  const [impact, setImpact] = useState<Loadable<WithdrawImpact>>({
    state: 'loading',
  })
  const [completed, setCompleted] = useState(0)
  // 進行中的影響範圍查詢；確認時若還沒回來就等它，不要求使用者重按
  const impactRequestRef = useRef<Promise<WithdrawImpact | null> | null>(null)
  const supervisor = role === 'SUPERVISOR'
  const disabled = Boolean(blockedReason) || pending

  function refreshImpact(): Promise<WithdrawImpact | null> {
    setImpact({ state: 'loading' })
    const request: Promise<WithdrawImpact | null> = loadImpact().then(
      (data) => {
        // 只採用最新一次查詢的結果，避免較早的回應覆蓋
        if (impactRequestRef.current === request) setImpact({ state: 'ready', data })
        return data
      },
      (caught: unknown) => {
        if (impactRequestRef.current === request) setImpact({ state: 'error', error: caught })
        return null
      },
    )
    impactRequestRef.current = request
    return request
  }

  function openDialog(action: Action) {
    setError(null)
    setBlockingIssues(null)
    setOpen(action)
    if (action === 'unpublish' || action === 'archive') void refreshImpact()
  }

  function close() {
    if (pending) return
    setOpen(null)
    setError(null)
    setBlockingIssues(null)
  }

  async function run(action: Action, task: () => Promise<void>) {
    setPending(true)
    setError(null)
    setBlockingIssues(null)
    try {
      await task()
      setOpen(null)
      setCompleted((count) => count + 1)
    } catch (caught) {
      const issues = action === 'submit' || action === 'unarchive' ? null : issuesFromError(caught, fieldLabels)
      if (issues) setBlockingIssues(issues)
      setError(workflowErrorMessage(caught, action !== 'submit'))
      // 服務的有效預約數可能已改變，重新取得
      if (action === 'unpublish' || action === 'archive') void refreshImpact()
    } finally {
      setPending(false)
    }
  }

  // 對話框（子元件）先嘗試把焦點還給觸發按鈕；按鈕已停用而失敗、焦點落在 body 時改到 fallbackFocusRef
  useEffect(() => {
    if (!completed) return
    const active = document.activeElement
    if (!active || active === document.body) fallbackFocusRef?.current?.focus({ preventScroll: true })
  }, [completed, fallbackFocusRef])

  const readyImpact = impact.state === 'ready' ? impact.data : null
  const canWithdraw = !singleton && !status.archived

  /**
   * 下架／封存的確認：影響範圍還在確認時先等結果（短暫顯示處理中），再決定是否送出；
   * 仍有公開引用時不送出，只顯示原因，且不當成 pending，讓「取消」與 Esc 仍可關閉對話框並回到觸發按鈕。
   * 影響範圍查詢失敗時照常送出，由後端再檢查引用。
   */
  async function confirmWithdraw(action: 'unpublish' | 'archive', reason: string) {
    let current = readyImpact
    if (impact.state === 'loading' && impactRequestRef.current) {
      setPending(true)
      setError(null)
      current = await impactRequestRef.current
      setPending(false)
    }
    if (current && current.references.length > 0) {
      setError(`仍有公開內容引用這個${itemLabel}，請先依上方清單改選其他項目並發布。`)
      return
    }
    const submit = action === 'unpublish' ? onUnpublish : onArchive
    void run(action, () => submit(reason, current))
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {!status.archived && (
          <button
            type="button"
            onClick={() => openDialog('submit')}
            disabled={disabled || status.review === 'pending'}
            className={`btn btn-sm ${supervisor ? 'btn-outline' : 'btn-primary'}`}
          >
            <Send size={16} aria-hidden="true" />
            {status.review === 'pending' ? '已送審' : status.review === 'stale' ? '重新送審' : '送審'}
          </button>
        )}
        {supervisor && !status.archived && (
          <button type="button" onClick={() => openDialog('publish')} disabled={disabled} className="btn btn-primary btn-sm">
            <Upload size={16} aria-hidden="true" />
            發布
          </button>
        )}
        {supervisor && canWithdraw && status.published && (
          <button type="button" onClick={() => openDialog('unpublish')} disabled={disabled} className="btn btn-outline btn-sm">
            <EyeOff size={16} aria-hidden="true" />
            下架
          </button>
        )}
        {supervisor && canWithdraw && (
          <button type="button" onClick={() => openDialog('archive')} disabled={disabled} className="btn btn-outline btn-sm">
            <Archive size={16} aria-hidden="true" />
            封存
          </button>
        )}
        {supervisor && !singleton && status.archived && (
          <button type="button" onClick={() => openDialog('unarchive')} disabled={disabled} className="btn btn-primary btn-sm">
            <ArchiveRestore size={16} aria-hidden="true" />
            解除封存
          </button>
        )}
      </div>
      {blockedReason && <p className="text-[0.9375rem] text-ink-muted">{blockedReason}</p>}
      {!supervisor && <p className="text-[0.9375rem] text-ink-muted">
        {import.meta.env.VITE_PRIVATE_PREVIEW ? '送審後，主管可在「待審內容」查看並發布至私人預覽站。' : '發布、下架與封存由主管執行；送審後主管會在「待審內容」看到這份草稿。'}
      </p>}
      {singleton && supervisor && <p className="text-[0.9375rem] text-ink-muted">這是網站固定資料，不能下架或封存；以發布新版本更新{siteName}。</p>}

      <ConfirmDialog
        open={open === 'submit'}
        title={status.review === 'stale' ? '重新送審這份草稿？' : '送審這份草稿？'}
        description={`目前草稿（v${draftVersion}）會列入主管的待審清單。送審後若再修改，需要重新送審。${siteName}內容在主管發布前不會改變。`}
        confirmLabel="送審"
        pending={pending && open === 'submit'}
        error={open === 'submit' ? (error ?? undefined) : undefined}
        onConfirm={() => void run('submit', onSubmit)}
        onCancel={close}
        fallbackFocusRef={fallbackFocusRef}
      />

      <PublishDialog
        open={open === 'publish'}
        draftVersion={draftVersion}
        everPublished={status.everPublished}
        fieldLabels={fieldLabels}
        loadPublishCheck={loadPublishCheck}
        onPublish={onPublish}
        onClose={() => setOpen(null)}
        fallbackFocusRef={fallbackFocusRef}
      />

      <ConfirmDialog
        open={open === 'unpublish'}
        title={`下架這個${itemLabel}？`}
        description={
          <>
            <ImpactDescription
              intro={`下架後${siteName}不再顯示（網址回到找不到頁面），草稿與所有版本都會保留，之後可以重新發布。`}
              impact={impact}
              itemLabel={itemLabel}
              onRetry={() => void refreshImpact()}
            />
            {blockingIssues && (
              <div className="mt-3">
                <IssueList issues={blockingIssues} />
              </div>
            )}
          </>
        }
        confirmLabel="下架"
        tone="danger"
        reason={{
          label: '下架用途與原因',
          required: true,
          maxLength: CONTENT_LIMITS.unpublishReason,
          description: '原因會寫入操作紀錄。',
        }}
        pending={pending && open === 'unpublish'}
        error={open === 'unpublish' && !blockingIssues ? (error ?? undefined) : undefined}
        onConfirm={(reason) => void confirmWithdraw('unpublish', reason)}
        onCancel={close}
        fallbackFocusRef={fallbackFocusRef}
      />

      <ConfirmDialog
        open={open === 'archive'}
        title={`封存這個${itemLabel}？`}
        description={
          <>
            <ImpactDescription
              intro={`封存後${status.published ? `${siteName}不再顯示，` : ''}也不會出現在一般列表（可用「已封存」篩選找到）。版本紀錄保留，解除封存後回到草稿。`}
              impact={impact}
              itemLabel={itemLabel}
              onRetry={() => void refreshImpact()}
            />
            {blockingIssues && (
              <div className="mt-3">
                <IssueList issues={blockingIssues} />
              </div>
            )}
          </>
        }
        confirmLabel="封存"
        tone="danger"
        reason={{
          label: '封存原因',
          required: true,
          maxLength: CONTENT_LIMITS.unpublishReason,
          description: '原因會寫入操作紀錄。',
        }}
        pending={pending && open === 'archive'}
        error={open === 'archive' && !blockingIssues ? (error ?? undefined) : undefined}
        onConfirm={(reason) => void confirmWithdraw('archive', reason)}
        onCancel={close}
        fallbackFocusRef={fallbackFocusRef}
      />

      <ConfirmDialog
        open={open === 'unarchive'}
        title="解除封存？"
        description="解除封存後回到草稿狀態，不會直接公開；需要時再送審與發布。"
        confirmLabel="解除封存"
        pending={pending && open === 'unarchive'}
        error={open === 'unarchive' ? (error ?? undefined) : undefined}
        onConfirm={() => void run('unarchive', onUnarchive)}
        onCancel={close}
        fallbackFocusRef={fallbackFocusRef}
      />
    </div>
  )
}
