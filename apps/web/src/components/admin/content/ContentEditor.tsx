import { useCallback, useRef, useState, type MouseEvent } from 'react'
import { Link } from 'react-router'
import { Eye, History, Save } from 'lucide-react'
import AdminPageHeader from '../ui/AdminPageHeader'
import SaveStatus from '../ui/SaveStatus'
import { focusFirstError } from '../ui/focusFirstError'
import { formatAdminDateTime } from '../ui/format'
import { useToast } from '../ui/useToast'
import { useUnsavedChangesPrompt } from '../ui/useUnsavedChangesPrompt'
import { ApiError, getErrorMessage } from '../../../lib/api/errors'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import { useDraftAutosave } from '../../../hooks/admin/content/useDraftAutosave'
import type { DraftSaveRequest } from '../../../hooks/admin/content/draftSaveQueue'
import { isEditConflict } from '../../../hooks/admin/content/errors'
import { CONTENT_ITEM_LABELS, previewPath, revisionsPath } from '../../../pages/admin/content/kinds'
import ConflictPanel, { type ServerDraftSnapshot } from './ConflictPanel'
import ContentStatusBadges from './ContentStatusBadges'
import WorkflowActions from './WorkflowActions'
import { useBottomBarScrollPadding } from './ui/useBottomBarScrollPadding'
import { WorkflowBlockedError, toFormErrors } from './model/issues'
import type { ContentEntryApi } from './model/api'
import type { ContentEntryView, KindDefinition } from './model/entry'
import type { EditorValue } from './model/payloads'
import type { EntryStatus } from './model/status'

interface Props<P> {
  definition: KindDefinition<P>
  /** 最新的伺服器資料（來自查詢快取）；表單內容只在第一次掛載時取用 */
  entry: ContentEntryView<P>
  api: ContentEntryApi<P>
  back?: { to: string; label: string }
}

interface WorkflowResult<P> {
  entry: ContentEntryView<P>
  message: string
}

function valueOf<P>(entry: ContentEntryView<P>): EditorValue<P> {
  return { slug: entry.slug ?? '', payload: entry.draft }
}

/** 比對與複製用：slug 與內容欄位攤平在同一層（單筆內容沒有 slug） */
function comparable<P>(value: EditorValue<P>, singleton: boolean): unknown {
  return singleton ? value.payload : { slug: value.slug, ...value.payload }
}

/**
 * 內容編輯頁：短欄位表單＋長文編輯器、自動儲存與明確儲存、衝突處理與工作流程操作。
 * - 表單狀態只在載入時取自伺服器；之後的伺服器回應只更新 version 與狀態，不改寫畫面上的輸入；
 * - 衝突時停止自動儲存，由使用者在衝突畫面選擇重新載入或以自己的內容覆寫。
 */
export default function ContentEditor<P>({ definition, entry, api, back }: Props<P>) {
  const admin = useCurrentAdmin()
  const toast = useToast()
  const formRef = useRef<HTMLDivElement>(null)
  const workflowHeadingRef = useRef<HTMLHeadingElement>(null)
  const saveBarRef = useRef<HTMLDivElement>(null)
  useBottomBarScrollPadding(saveBarRef)
  const [value, setValue] = useState<EditorValue<P>>(() => valueOf(entry))
  // 重新載入伺服器版本時遞增，讓表單與長文編輯器重新掛載
  const [formKey, setFormKey] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [conflict, setConflict] = useState<{
    server: ContentEntryView<P> | null
    error: unknown
  } | null>(null)
  const singleton = entry.singleton
  // 送審後再存檔，後端會清除送審標記：在這個頁面持續提示原送審已作廢，直到重新送審
  const [reviewInvalidated, setReviewInvalidated] = useState(false)
  const reviewPendingRef = useRef(entry.status.review === 'pending')

  const loadLatest = useCallback(async () => {
    setConflict({ server: null, error: null })
    try {
      const latest = await api.fetchLatest()
      setConflict({ server: latest, error: null })
    } catch (error) {
      setConflict({ server: null, error })
    }
  }, [api])

  const save = useCallback(
    async (request: DraftSaveRequest<EditorValue<P>>) => {
      try {
        const updated = await api.saveDraft(request)
        setErrors({})
        const pendingNow = updated.status.review === 'pending'
        if (reviewPendingRef.current && !pendingNow) setReviewInvalidated(true)
        reviewPendingRef.current = pendingNow
        return { version: updated.draftVersion, savedAt: updated.updatedAt }
      } catch (error) {
        if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') setErrors(toFormErrors(error.fieldErrors))
        // 衝突時向伺服器取最新草稿供比對
        if (isEditConflict(error)) void loadLatest()
        throw error
      }
    },
    [api, loadLatest],
  )

  const autosave = useDraftAutosave<EditorValue<P>>({
    version: entry.draftVersion,
    payload: value,
    save,
    isConflict: isEditConflict,
  })
  const { snapshot } = autosave
  const { dialog: leaveDialog } = useUnsavedChangesPrompt(snapshot.hasUnsavedChanges || snapshot.status === 'saving')
  const editAutosave = autosave.edit

  const onChange = useCallback(
    (next: EditorValue<P>) => {
      setValue(next)
      editAutosave(next)
    },
    [editAutosave],
  )

  const readOnly = entry.status.archived
  // 原送審作廢：以「需重新送審」呈現（標籤與送審按鈕文字）
  const status: EntryStatus = reviewInvalidated && entry.status.review === 'none' ? { ...entry.status, review: 'stale' } : entry.status
  const itemLabel = CONTENT_ITEM_LABELS[entry.kind]
  const title = definition.titleOf(value.payload) || entry.title || `未命名${itemLabel}`
  const preview = previewPath(entry.kind, entry.id)

  async function handleSave() {
    const outcome = await autosave.saveNow()
    if (outcome === 'saved') toast.success('已儲存', '已建立這份草稿的版本紀錄。')
    else if (outcome === 'failed') requestAnimationFrame(() => focusFirstError(formRef.current))
  }

  /** 送審、發布等：先把尚未儲存的輸入寫入，再以最新 version 執行 */
  async function runWorkflow(task: (version: number) => Promise<WorkflowResult<P>>) {
    const outcome = await autosave.flush()
    if (outcome === 'conflict') throw new WorkflowBlockedError('其他人已更新這份草稿，請先處理上方的版本衝突。')
    if (outcome !== 'saved') {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      throw new WorkflowBlockedError('草稿尚未儲存成功，請先修正欄位或重試儲存。')
    }
    try {
      const result = await task(autosave.getVersion())
      autosave.rebase(result.entry.draftVersion)
      reviewPendingRef.current = result.entry.status.review === 'pending'
      if (reviewPendingRef.current || result.entry.status.published) setReviewInvalidated(false)
      toast.success(result.message)
    } catch (error) {
      if (isEditConflict(error)) {
        autosave.markConflict(error)
        void loadLatest()
      }
      throw error
    }
  }

  function reloadFromServer() {
    const server = conflict?.server
    if (!server) return
    const next = valueOf(server)
    autosave.reset(server.draftVersion, next)
    setValue(next)
    setErrors({})
    setConflict(null)
    setFormKey((key) => key + 1)
    toast.show({ title: '已重新載入伺服器版本', tone: 'info' })
  }

  async function overwriteWithLocal() {
    const server = conflict?.server
    if (!server) return
    setConflict(null)
    const outcome = await autosave.overwriteWithLocal(server.draftVersion)
    if (outcome === 'saved') toast.success('已以你的內容覆寫並儲存')
  }

  function openPreview(e: MouseEvent<HTMLAnchorElement>) {
    if (!snapshot.hasUnsavedChanges && snapshot.status !== 'saving') return
    // 先寫入尚未儲存的輸入，預覽才看得到最新內容
    e.preventDefault()
    const win = window.open('', '_blank')
    void autosave.flush().then(() => {
      if (win) win.location.href = preview
      else window.location.assign(preview)
    })
  }

  const blockedReason = snapshot.status === 'conflict' ? '請先處理版本衝突。' : snapshot.status === 'failed' ? '草稿儲存失敗，請先重試儲存。' : null

  const saveError = snapshot.status === 'failed' ? getErrorMessage(snapshot.error) : undefined
  const serverSnapshot: ServerDraftSnapshot | null = conflict?.server
    ? {
        payload: comparable(valueOf(conflict.server), singleton),
        version: conflict.server.draftVersion,
        updatedAt: conflict.server.updatedAt,
        updatedByName: conflict.server.updatedByName,
      }
    : null

  return (
    <>
      <AdminPageHeader
        title={title}
        back={back}
        status={<ContentStatusBadges status={status} />}
        meta={
          <>
            最後更新：{entry.updatedByName ?? '系統'}，{formatAdminDateTime(entry.updatedAt)}・草稿 v{snapshot.version}
            {entry.status.publishedAt && `・公開版本發布於 ${formatAdminDateTime(entry.status.publishedAt)}`}
          </>
        }
        actions={
          <>
            <a href={preview} target="_blank" rel="noreferrer" onClick={openPreview} className="btn btn-outline btn-sm">
              <Eye size={16} aria-hidden="true" />
              預覽草稿
              <span className="sr-only">（另開分頁）</span>
            </a>
            <Link to={revisionsPath(entry.kind, entry.id)} className="btn btn-outline btn-sm">
              <History size={16} aria-hidden="true" />
              版本紀錄
            </Link>
          </>
        }
      />

      {conflict && (
        <ConflictPanel
          server={serverSnapshot}
          serverError={conflict.error}
          onRetryLoadServer={() => void loadLatest()}
          local={comparable(value, singleton)}
          labels={definition.fieldLabels}
          onReload={reloadFromServer}
          onOverwrite={() => void overwriteWithLocal()}
          busy={snapshot.status === 'saving'}
        />
      )}

      {readOnly && (
        <p role="status" className="mb-6 border-l-2 border-gold bg-paper-2 px-4 py-3 text-ink-soft">
          這個{itemLabel}已封存，內容只能查看。主管解除封存後才能再編輯。
        </p>
      )}
      {status.review === 'stale' && (
        <p role="status" className="mb-6 border-l-2 border-[#b07a1c] bg-[#fbf3e2] px-4 py-3 text-ink-soft">
          此草稿送審後已修改，原送審已作廢，請重新送審。
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div ref={formRef} className="min-w-0">
          <definition.Form key={formKey} value={value} onChange={onChange} errors={errors} entry={entry} readOnly={readOnly} />
        </div>

        <aside aria-label="儲存與發布" className="flex flex-col gap-5 self-start lg:sticky lg:top-6">
          <section className="border border-line bg-white px-4 py-4">
            <h2 className="font-medium">儲存</h2>
            <p className="mt-1 text-[0.9375rem] text-ink-muted">
              {import.meta.env.VITE_PRIVATE_PREVIEW
                ? '草稿自動儲存在私人預覽站。按「儲存」可保留版本。這裡的修改不會同步到本機或官網。'
                : '輸入後會自動儲存草稿；按「儲存」會另外建立一筆版本紀錄。官網內容要發布後才會改變。'}
            </p>
            <SaveStatus
              state={autosave.saveState}
              savedAt={snapshot.lastSavedAt ?? undefined}
              errorMessage={snapshot.status === 'conflict' ? '版本衝突，已停止自動儲存' : saveError}
              onRetry={snapshot.status === 'failed' ? autosave.retry : undefined}
              className="mt-3"
            />
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={readOnly || snapshot.status === 'conflict'}
              className="btn btn-primary btn-sm mt-3 w-full"
            >
              <Save size={16} aria-hidden="true" />
              儲存
            </button>
          </section>

          <section id="content-workflow" className="border border-line bg-white px-4 py-4">
            <h2 ref={workflowHeadingRef} tabIndex={-1} className="font-medium">
              送審與發布
            </h2>
            <div className="mt-3">
              <WorkflowActions
                role={admin.role}
                singleton={singleton}
                itemLabel={itemLabel}
                status={status}
                draftVersion={snapshot.version}
                blockedReason={blockedReason}
                fieldLabels={definition.fieldLabels}
                loadPublishCheck={api.publishCheck}
                loadImpact={api.impact}
                fallbackFocusRef={workflowHeadingRef}
                onSubmit={() =>
                  runWorkflow(async (version) => ({
                    entry: await api.submit(version),
                    message: import.meta.env.VITE_PRIVATE_PREVIEW ? '已加入預覽站的待審內容' : '已送審，主管會在待審內容看到這份草稿',
                  }))
                }
                onPublish={() =>
                  runWorkflow(async (version) => {
                    const outcome = await api.publish(version)
                    const fallback = outcome.unchanged ? '草稿與公開版本相同，沒有新的變更需要發布' : import.meta.env.VITE_PRIVATE_PREVIEW ? '已發布至私人預覽站' : '已發布，官網已更新'
                    return {
                      entry: outcome.entry,
                      message: outcome.message || fallback,
                    }
                  })
                }
                onUnpublish={(reason, impact) =>
                  runWorkflow(async (version) => ({
                    entry: await api.unpublish(version, reason, impact?.futureActiveAppointments ?? null),
                    message: import.meta.env.VITE_PRIVATE_PREVIEW ? '已從私人預覽站下架' : '已下架，官網不再顯示',
                  }))
                }
                onArchive={(reason, impact) =>
                  runWorkflow(async (version) => ({
                    entry: await api.archive(version, reason, impact?.futureActiveAppointments ?? null),
                    message: '已封存',
                  }))
                }
                onUnarchive={() =>
                  runWorkflow(async (version) => ({
                    entry: await api.unarchive(version),
                    message: '已解除封存，可以繼續編輯',
                  }))
                }
              />
            </div>
          </section>

          <section className="border border-line bg-paper px-4 py-4 text-[0.9375rem]">
            <h2 className="font-medium">狀態</h2>
            <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1.5">
              <dt className="text-ink-muted">公開版本</dt>
              <dd>
                {entry.status.published
                  ? `第 ${entry.status.publishedRevisionNo ?? '—'} 版${entry.status.publishedAt ? `（${formatAdminDateTime(entry.status.publishedAt)}）` : ''}`
                  : '目前沒有公開版本'}
              </dd>
              <dt className="text-ink-muted">送審</dt>
              <dd>
                {status.review === 'pending'
                  ? `待審（草稿 v${entry.status.reviewRequestedVersion ?? '—'}${entry.status.reviewRequestedByName ? `，${entry.status.reviewRequestedByName}` : ''}${entry.status.reviewRequestedAt ? `，${formatAdminDateTime(entry.status.reviewRequestedAt)}` : ''}）`
                  : status.review === 'stale'
                    ? '原送審已作廢，需重新送審'
                    : '未送審'}
              </dd>
              {entry.slug && (
                <>
                  <dt className="text-ink-muted">網址代稱</dt>
                  <dd className="break-all">{entry.slug}</dd>
                </>
              )}
            </dl>
          </section>
        </aside>
      </div>

      {/* 手機：固定在底部的儲存列 */}
      <div
        ref={saveBarRef}
        className="sticky bottom-0 z-20 -mx-4 mt-8 flex items-center justify-between gap-3 border-t border-line bg-paper/95 px-4 py-2 backdrop-blur lg:hidden"
      >
        <SaveStatus state={autosave.saveState} savedAt={snapshot.lastSavedAt ?? undefined} />
        <div className="flex shrink-0 gap-2">
          <a href="#content-workflow" className="btn btn-outline btn-sm">
            發布流程
          </a>
          <button type="button" onClick={() => void handleSave()} disabled={readOnly || snapshot.status === 'conflict'} className="btn btn-primary btn-sm">
            儲存
          </button>
        </div>
      </div>

      {leaveDialog}
    </>
  )
}
