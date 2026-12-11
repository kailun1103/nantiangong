import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { X } from 'lucide-react'
import { useContentOptions } from '../../../../hooks/admin/content/useContentOptions'
import { emptyRichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import ActionLinkField from '../fields/ActionLinkField'
import ContentMediaPicker from '../fields/ContentMediaPicker'
import { USAGE_PREVIEWS } from '../model/media'
import FormSection from '../fields/FormSection'
import RichTextField from '../fields/RichTextField'
import SeoFields from '../fields/SeoFields'
import TextField from '../fields/TextField'
import { fieldError, itemErrors } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import type { KindFormProps } from '../model/entry'
import type { HomePayload, HomeSection, HomeSectionType } from '../model/payloads'
import SortableList, { type SortableItem } from '../ui/SortableList'

const MAX = CONTENT_LIMITS.home

/** 首頁固定區塊的名稱（E2E 依此名稱操作「上移／下移 <名稱>」） */
const SECTION_LABELS: Record<HomeSectionType, string> = {
  hero: '主視覺',
  intro: '宗旨與介紹',
  services: '服務',
  events: '近期活動',
  priest: '道長',
  contact: '聯絡',
}

const SECTION_NOTES: Record<HomeSectionType, string> = {
  hero: '主視覺照片、主標語與主要按鈕',
  intro: '本宮簡介與宮內照片',
  services: '精選服務；未選擇時列出全部已發布服務',
  events: '依台北時間自動列出即將舉行的公開活動',
  priest: '第一位精選道長',
  contact: '電話、LINE 與地址（取自網站資訊）',
}

const linkClass = 'text-vermilion underline underline-offset-4'

interface SectionsFieldProps {
  sections: HomeSection[]
  onChange: (next: HomeSection[]) => void
  error?: string
  readOnly: boolean
}

/** 固定區塊的顯示開關與順序：上移／下移按鈕可用鍵盤完成，桌面另可拖拉 */
function SectionsField({ sections, onChange, error, readOnly }: SectionsFieldProps) {
  const id = useId()
  const items: SortableItem[] = sections.map((section) => {
    const name = SECTION_LABELS[section.type]
    return {
      id: section.type,
      name,
      title: <span className={section.visible ? 'font-medium' : 'text-ink-muted line-through'}>{name}</span>,
      meta: `${section.visible ? '' : '已隱藏・'}${SECTION_NOTES[section.type]}`,
      extra: (
        <label className="flex min-h-11 shrink-0 items-center gap-2 px-1">
          <input
            type="checkbox"
            checked={section.visible}
            disabled={readOnly}
            onChange={(e) => onChange(sections.map((item) => (item.type === section.type ? { ...item, visible: e.target.checked } : item)))}
            className="size-5 accent-vermilion"
          />
          <span className="text-[0.9375rem]">
            顯示<span className="sr-only">「{name}」區塊</span>
          </span>
        </label>
      ),
    }
  })

  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={[`${id}-description`, error ? `${id}-error` : ''].filter(Boolean).join(' ')}
      aria-invalid={error ? true : undefined}
      tabIndex={error ? -1 : undefined}
    >
      <p id={`${id}-label`} className="font-medium">
        區塊順序與顯示
      </p>
      <p id={`${id}-description`} className="mt-1 text-[0.9375rem] text-ink-muted">
        六個區塊固定存在，可調整順序或暫時隱藏。用「上移／下移」按鈕調整，桌面也可以拖拉。
      </p>
      <div className="mt-3">
        <SortableList
          label="首頁區塊順序"
          items={items}
          disabled={readOnly}
          onReorder={(ids) => onChange(ids.flatMap((type) => sections.filter((section) => section.type === type)))}
        />
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[0.9375rem] text-vermilion">
          {error}
        </p>
      )}
    </div>
  )
}

interface FeaturedFieldProps {
  kind: 'SERVICE' | 'PRIEST'
  legend: string
  /** 單一項目的名稱，例如「服務」「道長」 */
  itemLabel: string
  /** payload 欄位路徑（錯誤用） */
  path: 'featuredServiceIds' | 'featuredPriestIds'
  ids: string[]
  onChange: (next: string[]) => void
  max: number
  description: ReactNode
  errors: Record<string, string>
  readOnly: boolean
}

/**
 * 精選引用：只能加入已發布的項目，可排序與移除。
 * 已選的項目後來下架或封存時保留顯示並提示，讓使用者自行移除後再發布首頁。
 */
function FeaturedField({ kind, legend, itemLabel, path, ids, onChange, max, description, errors, readOnly }: FeaturedFieldProps) {
  const id = useId()
  const { options, query } = useContentOptions(kind)
  const [adding, setAdding] = useState('')
  const loaded = query.isSuccess
  const available = options.filter((option) => option.published && !ids.includes(option.id))
  const unpublishedCount = options.filter((option) => !option.published && !ids.includes(option.id)).length
  const full = ids.length >= max
  const listError = errors[path]
  const perItem = itemErrors(errors, path)
  // 已選但目前不能引用（未發布、封存或找不到）的項目，前端先標成錯誤
  const hasStale = loaded && ids.some((itemId) => !options.some((option) => option.id === itemId && option.published))
  const invalid = Boolean(listError) || Object.keys(perItem).length > 0 || hasStale

  function remove(target: string) {
    onChange(ids.filter((item) => item !== target))
  }

  function add() {
    if (!adding || full || ids.includes(adding)) return
    onChange([...ids, adding])
    setAdding('')
  }

  const items: SortableItem[] = ids.map((itemId, index) => {
    const option = options.find((candidate) => candidate.id === itemId)
    const name = option?.title ?? (loaded ? `找不到的${itemLabel}` : '載入中…')
    const problem = perItem[index] ?? (loaded && !option?.published ? `這個${itemLabel}尚未發布或已封存，請移除後再發布首頁。` : undefined)
    return {
      id: itemId,
      name,
      title: name,
      meta: problem ? <span className="text-vermilion">{problem}</span> : undefined,
      extra: readOnly ? undefined : (
        <button
          type="button"
          onClick={() => remove(itemId)}
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-vermilion hover:text-vermilion max-sm:size-11"
        >
          <X size={16} aria-hidden="true" />
          <span className="sr-only">移除 {name}</span>
        </button>
      ),
    }
  })

  return (
    <fieldset
      aria-describedby={[`${id}-description`, listError ? `${id}-error` : ''].filter(Boolean).join(' ')}
      aria-invalid={invalid ? true : undefined}
      tabIndex={invalid ? -1 : undefined}
      className="min-w-0"
    >
      <legend className="flex items-baseline gap-2 font-medium">
        {legend}
        <span className="text-sm font-normal text-ink-muted">選填，最多 {max} 項</span>
      </legend>
      <div id={`${id}-description`} className="mt-1 text-[0.9375rem] text-ink-muted">
        {description}
      </div>

      <div className="mt-3">
        {ids.length > 0 ? (
          <SortableList label={`${legend}順序`} items={items} disabled={readOnly} onReorder={onChange} />
        ) : (
          <p className="border border-dashed border-line-strong px-4 py-3 text-[0.9375rem] text-ink-muted">尚未選擇{itemLabel}。</p>
        )}
      </div>

      {!readOnly && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor={`${id}-add`} className="text-[0.9375rem]">
              加入{itemLabel}
            </label>
            <select
              id={`${id}-add`}
              value={adding}
              disabled={full || available.length === 0}
              onChange={(e) => setAdding(e.target.value)}
              className="field mt-1"
            >
              <option value="">
                {!loaded ? '載入中…' : full ? `已達上限 ${max} 項` : available.length ? `選擇已發布的${itemLabel}` : `沒有可加入的已發布${itemLabel}`}
              </option>
              {available.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.title}
                </option>
              ))}
            </select>
          </div>
          <button type="button" onClick={add} disabled={!adding || full} className="btn btn-outline btn-sm">
            加入
          </button>
        </div>
      )}

      {query.isError && <p className="mt-1.5 text-[0.9375rem] text-vermilion">無法載入{itemLabel}清單，請稍後重新整理。</p>}
      {loaded && unpublishedCount > 0 && (
        <p className="mt-1.5 text-[0.9375rem] text-ink-muted">
          另有 {unpublishedCount} 個{itemLabel}尚未發布，發布後才能加入。
        </p>
      )}
      {listError && (
        <p id={`${id}-error`} className="mt-1.5 text-[0.9375rem] text-vermilion">
          {listError}
        </p>
      )}
    </fieldset>
  )
}

/** 首頁：主視覺、宗旨與介紹、固定區塊的顯示與順序、精選服務與道長 */
export default function HomeForm({ value, onChange, errors, readOnly }: KindFormProps<HomePayload>) {
  const payload = value.payload
  const set = <K extends keyof HomePayload>(key: K, next: HomePayload[K]) => onChange({ ...value, payload: { ...payload, [key]: next } })

  return (
    <div className="flex flex-col gap-10">
      <p className="border-l-2 border-gold bg-paper-2 px-4 py-3 text-[0.9375rem] text-ink-soft">
        宮名、主祀神明與宗派來自
        <Link to="/admin/content/temple" className={linkClass}>
          宮廟資料
        </Link>
        ，電話、LINE 與地址來自
        <Link to="/admin/content/site-settings" className={linkClass}>
          網站資訊
        </Link>
        ；首頁不另存一份，避免資料互相矛盾。
      </p>

      <FormSection title="主視覺">
        <ContentMediaPicker
          label="主視覺照片"
          value={payload.heroImage}
          onChange={(heroImage) => set('heroImage', heroImage)}
          error={fieldError(errors, 'heroImage')}
          description="首頁最上方的大圖，手機、平板、桌面都會滿版顯示：宮名壓在右上、標語與按鈕壓在左下。調整焦點，讓重點落在照片中段，各尺寸的裁切都保留得到。"
          aspect="hero"
          previews={USAGE_PREVIEWS.homeHero}
          readOnly={readOnly}
        />
        <TextField
          label="主標語"
          rows={2}
          value={payload.tagline}
          onChange={(tagline) => set('tagline', tagline)}
          max={MAX.tagline}
          description="可換行，官網依換行顯示。"
          error={fieldError(errors, 'tagline')}
          readOnly={readOnly}
        />
        <TextField
          label="簡短說明"
          rows={2}
          value={payload.lead}
          onChange={(lead) => set('lead', lead)}
          max={MAX.lead}
          description="顯示在主標語下方。"
          error={fieldError(errors, 'lead')}
          readOnly={readOnly}
        />
        <ActionLinkField
          legend="主要按鈕"
          path="primaryCta"
          value={payload.primaryCta}
          onChange={(primaryCta) => set('primaryCta', primaryCta)}
          errors={errors}
          description="可連到站內頁面（例如 /appointment）、電話或 https LINE 網址。未設定時官網顯示 LINE 諮詢按鈕。"
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="宗旨與介紹">
        <RichTextField
          label="本宮簡介"
          value={payload.intro ?? emptyRichTextDoc()}
          onChange={(intro) => set('intro', intro)}
          error={fieldError(errors, 'intro')}
          readOnly={readOnly}
          description="首頁介紹區塊的文字；宗旨取自宮廟資料。"
        />
        <ContentMediaPicker
          label="宮內照片"
          previews={USAGE_PREVIEWS.homeInterior}
          value={payload.interiorImage}
          onChange={(interiorImage) => set('interiorImage', interiorImage)}
          error={fieldError(errors, 'interiorImage')}
          description="介紹區塊旁的照片。"
          aspect="portrait"
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="區塊">
        <SectionsField
          sections={payload.sections}
          onChange={(sections) => set('sections', sections)}
          error={fieldError(errors, 'sections')}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="精選" description="只能選已發布的項目；發布首頁時會再確認引用對象仍是公開狀態。">
        <FeaturedField
          kind="SERVICE"
          legend="精選服務"
          itemLabel="服務"
          path="featuredServiceIds"
          ids={payload.featuredServiceIds}
          onChange={(featuredServiceIds) => set('featuredServiceIds', featuredServiceIds)}
          max={MAX.featuredServices}
          description="首頁服務區塊依這裡的順序顯示；未選擇時列出全部已發布服務。"
          errors={errors}
          readOnly={readOnly}
        />
        <FeaturedField
          kind="PRIEST"
          legend="精選道長"
          itemLabel="道長"
          path="featuredPriestIds"
          ids={payload.featuredPriestIds}
          onChange={(featuredPriestIds) => set('featuredPriestIds', featuredPriestIds)}
          max={MAX.featuredPriests}
          description="首頁道長區塊介紹排在第一位的道長；未選擇時使用公開順序的第一位。"
          errors={errors}
          readOnly={readOnly}
        />
      </FormSection>

      <SeoFields
        value={payload.seo}
        onChange={(seo) => set('seo', seo)}
        errors={errors}
        fallbackTitle="網站資訊的網站標題"
        fallbackDescription="網站資訊的預設描述"
        readOnly={readOnly}
      />
    </div>
  )
}
