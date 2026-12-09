import { useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { Route } from './+types/ContentNewPage'
import { adminMeta } from '../../../lib/seo'
import { ApiError, getErrorMessage } from '../../../lib/api/errors'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import NotFoundState from '../../../components/admin/ui/NotFoundState'
import { focusFirstError } from '../../../components/admin/ui/focusFirstError'
import { useToast } from '../../../components/admin/ui/useToast'
import FormField from '../../../components/admin/ui/FormField'
import SlugField from '../../../components/admin/content/fields/SlugField'
import TextField from '../../../components/admin/content/fields/TextField'
import { toFormErrors } from '../../../components/admin/content/model/issues'
import { CONTENT_LIMITS } from '../../../components/admin/content/model/limits'
import { DEITY_CATEGORIES, DEITY_CATEGORY_LABELS, type DeityCategory } from '../../../components/admin/content/model/payloads'
import { charCount, slugProblem } from '../../../components/admin/content/model/validation'
import { initialPayload } from '../../../hooks/admin/content/api'
import { useCreateContent } from '../../../hooks/admin/content/useContent'
import { API_KIND_OF, CONTENT_ITEM_LABELS, CONTENT_KIND_LABELS, contentKindFromPath, editPath, listPath, type ContentKind } from './kinds'
import { readListSearch } from './navigation'

/* 新增多筆內容：先建立草稿（名稱、網址代稱），之後在編輯頁補齊內容 */

function titleFor(pathname: string): string {
  const kind = contentKindFromPath(pathname)
  return kind ? `新增${CONTENT_ITEM_LABELS[kind]}` : '新增內容'
}

export function meta({ location }: Route.MetaArgs) {
  return adminMeta(titleFor(location.pathname))
}

const NAME_LABEL: Record<ContentKind, string> = {
  events: '標題',
  services: '服務名稱',
  deities: '神明名稱',
  priests: '姓名',
}

const NAME_MAX: Record<ContentKind, number> = {
  events: CONTENT_LIMITS.event.title,
  services: CONTENT_LIMITS.service.name,
  deities: CONTENT_LIMITS.deity.name,
  priests: CONTENT_LIMITS.priest.name,
}

/** 有詳細頁的種類才有公開網址 */
const PATH_PREFIX: Record<ContentKind, string | null> = {
  events: '/events/',
  services: '/services/',
  deities: null,
  priests: null,
}

export default function ContentNewPage() {
  const { pathname, state } = useLocation()
  const kind = contentKindFromPath(pathname)
  if (!kind) return <NotFoundState backTo="/admin" backLabel="回到後台首頁" />
  return <NewContentForm key={kind} kind={kind} listSearch={readListSearch(state)} />
}

function NewContentForm({ kind, listSearch }: { kind: ContentKind; listSearch: string }) {
  const navigate = useNavigate()
  const toast = useToast()
  const formRef = useRef<HTMLFormElement>(null)
  const apiKind = API_KIND_OF[kind]
  const create = useCreateContent(apiKind)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [category, setCategory] = useState<DeityCategory>('MAIN')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const itemLabel = CONTENT_ITEM_LABELS[kind]
  const nameKey = kind === 'events' ? 'title' : 'name'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    const next: Record<string, string> = {}
    if (!name.trim()) next[nameKey] = `請填寫${NAME_LABEL[kind]}`
    else if (charCount(name) > NAME_MAX[kind]) next[nameKey] = `${NAME_LABEL[kind]}請在 ${NAME_MAX[kind]} 字以內`
    const slugError = slugProblem(slug, false)
    if (slugError) next.slug = slugError
    setErrors(next)
    if (Object.keys(next).length > 0) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    const fields: Record<string, unknown> = { [nameKey]: name.trim() }
    if (kind === 'deities') fields.category = category
    try {
      const entry = await create.mutateAsync({ slug: slug || undefined, payload: initialPayload(apiKind, fields) })
      toast.success(`已建立${itemLabel}草稿`, '請繼續填寫內容；輸入後會自動儲存。')
      navigate(editPath(kind, entry.id), { replace: true, state: { listSearch } })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR' && Object.keys(error.fieldErrors).length > 0) {
        setErrors(toFormErrors(error.fieldErrors))
        requestAnimationFrame(() => focusFirstError(formRef.current))
      } else {
        setFormError(getErrorMessage(error))
      }
    }
  }

  return (
    <>
      <AdminPageHeader
        title={`新增${itemLabel}`}
        description="先建立草稿，再到編輯頁補齊內容。草稿不會出現在官網，需要送審並由主管發布。"
        back={{ to: `${listPath(kind)}${listSearch}`, label: `回到${CONTENT_KIND_LABELS[kind]}列表` }}
      />
      <form ref={formRef} onSubmit={(e) => void submit(e)} noValidate className="flex max-w-2xl flex-col gap-6">
        <TextField label={NAME_LABEL[kind]} required value={name} onChange={setName} max={NAME_MAX[kind]} error={errors[nameKey]} />
        {kind === 'deities' && (
          <FormField label="分類" required error={errors.category}>
            {(control) => (
              <select
                {...control}
                value={category}
                onChange={(e) => setCategory(DEITY_CATEGORIES.find((value) => value === e.target.value) ?? 'MAIN')}
                className="field"
              >
                {DEITY_CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {DEITY_CATEGORY_LABELS[value]}
                  </option>
                ))}
              </select>
            )}
          </FormField>
        )}
        <SlugField value={slug} onChange={setSlug} locked={false} pathPrefix={PATH_PREFIX[kind]} required={false} error={errors.slug} />
        <p className="-mt-3 text-[0.9375rem] text-ink-muted">網址代稱可先留空，系統會自動產生，發布前仍可修改。</p>
        {formError && (
          <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-3 py-2">
            無法建立草稿：{formError}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={create.isPending} className="btn btn-primary">
            {create.isPending ? '建立中…' : '建立草稿'}
          </button>
        </div>
      </form>
    </>
  )
}
