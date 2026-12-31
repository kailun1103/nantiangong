import { Link } from 'react-router'
import { useContentOptions } from '../../../../hooks/admin/content/useContentOptions'
import { emptyRichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import FormField from '../../ui/FormField'
import ContentMediaPicker from '../fields/ContentMediaPicker'
import { USAGE_PREVIEWS } from '../model/media'
import FormSection from '../fields/FormSection'
import RichTextField from '../fields/RichTextField'
import SeoFields from '../fields/SeoFields'
import StringListField from '../fields/StringListField'
import TextField from '../fields/TextField'
import { fieldError, itemErrors } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import type { KindFormProps } from '../model/entry'
import type { TemplePayload } from '../model/payloads'

const MAX = CONTENT_LIMITS.temple

interface MainDeityFieldProps {
  value: string | null
  onChange: (next: string | null) => void
  error?: string
  readOnly: boolean
}

/** 主祀引用：只能選已發布、分類為主祀的神明；目前的引用失效時保留顯示並提示 */
function MainDeityField({ value, onChange, error, readOnly }: MainDeityFieldProps) {
  const { options, query } = useContentOptions('DEITY', { category: 'MAIN' })
  const choices = options.filter((option) => option.published && option.category === 'MAIN')
  const loaded = query.isSuccess
  const current = value === null ? undefined : options.find((option) => option.id === value)
  const currentInvalid = value !== null && loaded && !choices.some((option) => option.id === value)
  const hint = currentInvalid ? '目前選擇的神明尚未發布、已封存或不是主祀，請改選後再發布。' : undefined

  return (
    <FormField
      label="主祀神明"
      error={error ?? hint}
      description={
        <>
          只能選已發布、分類為主祀的神明。祖廟與奉祀數量由這位神明的資料取用，請到
          <Link to="/admin/content/deities" className="text-vermilion underline underline-offset-4">
            神明與護法
          </Link>
          編輯；切換主祀要發布後才生效。
        </>
      }
    >
      {(control) => (
        <>
          <select {...control} value={value ?? ''} disabled={readOnly} onChange={(e) => onChange(e.target.value || null)} className="field md:max-w-md">
            <option value="">未指定</option>
            {value !== null && !choices.some((option) => option.id === value) && (
              <option value={value}>{loaded ? `${current?.title ?? '找不到的神明'}（無法引用）` : '載入中…'}</option>
            )}
            {choices.map((option) => (
              <option key={option.id} value={option.id}>
                {option.title}
              </option>
            ))}
          </select>
          {query.isError && <p className="mt-1.5 text-[0.9375rem] text-vermilion">無法載入神明清單，請稍後重新整理。</p>}
          {loaded && choices.length === 0 && (
            <p className="mt-1.5 text-[0.9375rem] text-ink-muted">目前沒有已發布的主祀神明；請先新增分類為「主祀」的神明並發布。</p>
          )}
        </>
      )}
    </FormField>
  )
}

/** 宮廟資料：宮名、簡稱、附名、宗派、宗旨、沿革、宮內照片與主祀引用 */
export default function TempleForm({ value, onChange, errors, readOnly }: KindFormProps<TemplePayload>) {
  const payload = value.payload
  const set = <K extends keyof TemplePayload>(key: K, next: TemplePayload[K]) => onChange({ ...value, payload: { ...payload, [key]: next } })

  return (
    <div className="flex flex-col gap-10">
      <FormSection title="宮名與宗派" description="宮名、宗派等共同資料會用在頁首、頁尾、首頁與關於本宮，只需要在這裡維護一份。">
        <TextField
          label="宮名"
          required
          value={payload.name}
          onChange={(name) => set('name', name)}
          max={MAX.name}
          description="完整宮名，頁尾、分享與搜尋結果會使用。"
          error={fieldError(errors, 'name')}
          readOnly={readOnly}
        />
        <div className="grid gap-6 md:grid-cols-2">
          <TextField
            label="簡稱"
            required
            value={payload.shortName}
            onChange={(shortName) => set('shortName', shortName)}
            max={MAX.shortName}
            description="較短的稱呼。"
            error={fieldError(errors, 'shortName')}
            readOnly={readOnly}
          />
          <TextField
            label="附名"
            value={payload.subName}
            onChange={(subName) => set('subName', subName)}
            max={MAX.subName}
            description="接在簡稱後的附名；沒有可留空。"
            error={fieldError(errors, 'subName')}
            readOnly={readOnly}
          />
        </div>
        <TextField
          label="宗派"
          value={payload.lineage}
          onChange={(lineage) => set('lineage', lineage)}
          max={MAX.lineage}
          description="未填時官網不顯示這一項。"
          error={fieldError(errors, 'lineage')}
          readOnly={readOnly}
          className="md:max-w-md"
        />
        <StringListField
          label="宗旨"
          itemLabel="宗旨"
          description={`每項最多 ${MAX.principle} 字，官網依順序以「、」連接顯示。`}
          items={payload.principles}
          onChange={(principles) => set('principles', principles)}
          maxItems={MAX.principles}
          maxItemLength={MAX.principle}
          error={errors.principles}
          itemErrors={itemErrors(errors, 'principles')}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="主祀">
        <MainDeityField
          value={payload.mainDeityId}
          onChange={(mainDeityId) => set('mainDeityId', mainDeityId)}
          error={fieldError(errors, 'mainDeityId')}
          readOnly={readOnly}
        />
      </FormSection>

      <FormSection title="沿革">
        <RichTextField
          label="沿革"
          value={payload.history ?? emptyRichTextDoc()}
          onChange={(history) => set('history', history)}
          error={fieldError(errors, 'history')}
          readOnly={readOnly}
          description="本宮的由來與歷史，請以宮方提供的資料為準；尚未確認的部分先不要填。"
        />
      </FormSection>

      <FormSection title="宮內照片">
        <ContentMediaPicker
          label="宮內照片"
          value={payload.image}
          onChange={(image) => set('image', image)}
          error={fieldError(errors, 'image')}
          description="顯示在「關於本宮」頁最下方的本宮沿革，沒有照片時不顯示；可調整焦點避免重要部分被裁切。"
          aspect="cover"
          previews={USAGE_PREVIEWS.temple}
          readOnly={readOnly}
        />
      </FormSection>

      <SeoFields
        value={payload.seo}
        onChange={(seo) => set('seo', seo)}
        errors={errors}
        fallbackTitle="關於本宮"
        fallbackDescription="由宮名、主祀神明、祖廟與宗派自動產生"
        readOnly={readOnly}
      />
    </div>
  )
}
