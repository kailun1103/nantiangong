import { useId, useRef, useState, type FormEvent } from 'react'
import { Save } from 'lucide-react'
import { fetchMedia, type MediaDetail, type MediaUpdateInput } from '../../../hooks/admin/media/api'
import { useUpdateMedia } from '../../../hooks/admin/media/useMedia'
import { ApiError } from '../../../lib/api/errors'
import { textLength } from '../../../lib/textLength'
import FormField from '../ui/FormField'
import { focusFirstErrorSoon } from '../ui/focusFirstError'
import { useToast } from '../ui/useToast'
import { useUnsavedChangesPrompt } from '../ui/useUnsavedChangesPrompt'
import CropPreviews from './CropPreviews'
import FocalPointEditor from './FocalPointEditor'
import MediaConflictPanel, { type ConflictState } from './MediaConflictPanel'
import { mediaFieldValues, mediaFieldsText, mediaMergePatch, parseTags, type MediaFieldValues } from './mediaFormat'

// 上限與 API 相同；字數以 textLength 計算（與後端 MaxLength 相同，emoji 算 1 字）
const TITLE_MAX = 120
const CATEGORY_MAX = 30
const ALT_MAX = 200
const TAG_MAX = 30
const TAGS_MAX = 20

interface FormState {
  title: string
  category: string
  tagsText: string
  defaultAlt: string
  focalX: number
  focalY: number
}

function initialState(media: MediaDetail): FormState {
  return {
    title: media.title,
    category: media.category ?? '',
    tagsText: media.tags.join('、'),
    defaultAlt: media.defaultAlt,
    focalX: media.focalX,
    focalY: media.focalY,
  }
}

/** 送出用的值（去除前後空白、標籤拆分） */
function toFieldValues(state: FormState): MediaFieldValues {
  return {
    title: state.title.trim(),
    category: state.category.trim(),
    tags: parseTags(state.tagsText),
    defaultAlt: state.defaultAlt.trim(),
    focalX: state.focalX,
    focalY: state.focalY,
  }
}

function validate(state: FormState): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!state.title.trim()) errors.title = '請輸入名稱'
  else if (textLength(state.title.trim()) > TITLE_MAX) errors.title = `名稱請在 ${TITLE_MAX} 字以內`
  if (textLength(state.category.trim()) > CATEGORY_MAX) errors.category = `分類請在 ${CATEGORY_MAX} 字以內`
  const tags = parseTags(state.tagsText)
  if (tags.length > TAGS_MAX) errors.tags = `標籤最多 ${TAGS_MAX} 個`
  else if (tags.some((tag) => textLength(tag) > TAG_MAX)) errors.tags = `每個標籤請在 ${TAG_MAX} 字以內`
  if (textLength(state.defaultAlt.trim()) > ALT_MAX) errors.defaultAlt = `替代文字請在 ${ALT_MAX} 字以內`
  return errors
}

interface Props {
  media: MediaDetail
  categories: string[]
  onReload: () => void
}

/**
 * 媒體 metadata 編輯：名稱、分類、標籤、預設替代文字與預設焦點。
 * 以 expectedVersion 送出；被別人先改過時提示重新載入，不覆蓋對方的修改。
 * 這些是「之後選用時的預設值」，不會改動已發布內容的替代文字與焦點。
 */
export default function MediaEditForm({ media, categories, onReload }: Props) {
  const [state, setState] = useState(() => initialState(media))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [conflict, setConflict] = useState<ConflictState | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const update = useUpdateMedia(media.id)
  const toast = useToast()
  const listId = useId()
  const initial = initialState(media)
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)
  const leavePrompt = useUnsavedChangesPrompt(dirty)
  const previewSrc = media.previewUrl
  const base = mediaFieldValues(media)
  const mine = toFieldValues(state)

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setState((previous) => ({ ...previous, [key]: value }))
  }

  // 衝突時另外取得最新版本供比對；不寫入查詢快取，否則表單（key＝version）會重新掛載而清掉輸入
  function loadLatest() {
    setConflict({ status: 'loading' })
    fetchMedia(media.id).then(
      (latest) => setConflict({ status: 'ready', latest }),
      (error: unknown) => setConflict({ status: 'error', message: error instanceof Error ? error.message : '未知錯誤' }),
    )
  }

  function save(input: MediaUpdateInput, successMessage: string) {
    // 用 mutateAsync：儲存成功後版本號改變，這個表單（key＝version）會重新掛載，
    // mutate 的元件層 callback 在卸載後不會執行，成功提示會遺失
    void update.mutateAsync(input).then(
      () => toast.success(successMessage),
      (error: unknown) => {
        if (error instanceof ApiError && error.code === 'EDIT_CONFLICT') {
          loadLatest()
          return
        }
        if (error instanceof ApiError && Object.keys(error.fieldErrors).length > 0) {
          setErrors(error.fieldErrors)
          focusFirstErrorSoon(() => formRef.current)
        }
      },
    )
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const nextErrors = validate(state)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      // 錯誤狀態渲染（aria-invalid）後才能找到欄位
      focusFirstErrorSoon(() => form)
      return
    }
    save({ expectedVersion: media.version, ...mine }, '已儲存照片資訊')
  }

  /** 使用者看過比對後選擇：只把自己改過的欄位套用到最新版本 */
  function applyMineToLatest() {
    if (conflict?.status !== 'ready') return
    const nextErrors = validate(state)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      focusFirstErrorSoon(() => formRef.current)
      return
    }
    save({ expectedVersion: conflict.latest.version, ...mediaMergePatch(base, mine) }, '已把你的修改套用到最新版本')
  }

  function copyMine() {
    const text = mediaFieldsText(mine)
    navigator.clipboard.writeText(text).then(
      () => toast.success('已複製你的內容'),
      () => toast.error('無法複製', '瀏覽器不允許存取剪貼簿，請直接從下方表單選取文字。'),
    )
  }

  const saveError = update.error && !(update.error instanceof ApiError && update.error.code === 'EDIT_CONFLICT') ? update.error.message : null

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-labelledby={`${listId}-title`} className="flex flex-col gap-5">
      {leavePrompt.dialog}
      <h2 id={`${listId}-title`} className="text-lg tracking-[0.06em]">
        照片資訊
      </h2>

      {conflict && (
        <MediaConflictPanel
          state={conflict}
          base={base}
          mine={mine}
          latestValues={conflict.status === 'ready' ? mediaFieldValues(conflict.latest) : null}
          pending={update.isPending}
          onApplyMine={applyMineToLatest}
          onCopyMine={copyMine}
          onDiscard={() => {
            setConflict(null)
            onReload()
          }}
        />
      )}

      <FormField label="名稱" required error={errors.title} count={{ value: textLength(state.title.trim()), max: TITLE_MAX }}>
        {(control) => <input {...control} type="text" value={state.title} onChange={(e) => set('title', e.target.value)} className="field" />}
      </FormField>

      <FormField label="分類" error={errors.category} description="可從建議中選擇，也可輸入新的分類。">
        {(control) => (
          <>
            <input
              {...control}
              type="text"
              list={`${listId}-categories`}
              value={state.category}
              onChange={(e) => set('category', e.target.value)}
              className="field"
            />
            <datalist id={`${listId}-categories`}>
              {categories.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </>
        )}
      </FormField>

      <FormField label="標籤" error={errors.tags} description="多個標籤以頓號或逗號分隔，例如：正殿、夜景。">
        {(control) => <input {...control} type="text" value={state.tagsText} onChange={(e) => set('tagsText', e.target.value)} className="field" />}
      </FormField>

      <FormField
        label="預設替代文字"
        error={errors.defaultAlt}
        description="在內容中選用這張照片時預先帶入；各用途可再修改。修改這裡不會改到已發布的內容。"
        count={{ value: textLength(state.defaultAlt.trim()), max: ALT_MAX }}
      >
        {(control) => (
          <textarea {...control} rows={3} value={state.defaultAlt} onChange={(e) => set('defaultAlt', e.target.value)} className="field resize-y" />
        )}
      </FormField>

      {previewSrc && (
        <fieldset className="min-w-0">
          <legend className="font-medium">預設焦點</legend>
          <p className="mt-1 mb-3 text-[0.9375rem] text-ink-muted">裁切成橫幅、方圖或肖像時保留的位置；只影響之後選用的預設值，不修改原圖。</p>
          <FocalPointEditor
            src={previewSrc}
            focalX={state.focalX}
            focalY={state.focalY}
            imageLabel={state.title}
            onChange={(next) => setState((previous) => ({ ...previous, ...next }))}
          />
          <CropPreviews src={previewSrc} focalX={state.focalX} focalY={state.focalY} className="mt-4" />
        </fieldset>
      )}

      {saveError && (
        <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          儲存失敗：{saveError}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={update.isPending || !dirty} aria-busy={update.isPending} className="btn btn-primary btn-sm">
          <Save size={16} aria-hidden="true" />
          {update.isPending ? '儲存中…' : '儲存'}
        </button>
        {dirty && !update.isPending && (
          <button type="button" onClick={() => setState(initial)} className="btn btn-outline btn-sm">
            還原修改
          </button>
        )}
        <span className="text-[0.9375rem] text-ink-muted" aria-live="polite">
          {dirty ? '尚未儲存' : ''}
        </span>
      </div>
    </form>
  )
}
