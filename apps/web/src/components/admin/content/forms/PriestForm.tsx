import { Link } from 'react-router'
import { emptyRichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import ContentMediaPicker from '../fields/ContentMediaPicker'
import { USAGE_PREVIEWS } from '../model/media'
import FormSection from '../fields/FormSection'
import RichTextField from '../fields/RichTextField'
import SlugField from '../fields/SlugField'
import TextField from '../fields/TextField'
import { fieldError } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import type { KindFormProps } from '../model/entry'
import type { PriestPayload } from '../model/payloads'

const MAX = CONTENT_LIMITS.priest

/** 道長：姓名、法號、宗派、經歷長文與肖像；顯示順序在列表的「發布排序」調整 */
export default function PriestForm({ value, onChange, errors, entry, readOnly }: KindFormProps<PriestPayload>) {
  const payload = value.payload
  const set = <K extends keyof PriestPayload>(key: K, next: PriestPayload[K]) => onChange({ ...value, payload: { ...payload, [key]: next } })

  return (
    <div className="flex flex-col gap-10">
      <FormSection
        title="基本資料"
        description={
          <>
            首頁要介紹哪位道長，在
            <Link to="/admin/content/home" className="text-vermilion underline underline-offset-4">
              首頁
            </Link>
            的「精選道長」設定；被首頁引用的道長，下架前要先改選其他人。
          </>
        }
      >
        <TextField
          label="姓名"
          required
          value={payload.name}
          onChange={(name) => set('name', name)}
          max={MAX.name}
          error={fieldError(errors, 'name')}
          readOnly={readOnly}
        />
        <SlugField
          value={value.slug}
          onChange={(slug) => onChange({ ...value, slug })}
          locked={!entry.slugEditable}
          pathPrefix={null}
          error={errors.slug}
          readOnly={readOnly}
        />
        <div className="grid gap-6 md:grid-cols-2">
          <TextField
            label="法號"
            value={payload.daoName}
            onChange={(daoName) => set('daoName', daoName)}
            max={MAX.daoName}
            description="未填時官網不顯示這一項。"
            error={fieldError(errors, 'daoName')}
            readOnly={readOnly}
          />
          <TextField
            label="宗派"
            value={payload.lineage}
            onChange={(lineage) => set('lineage', lineage)}
            max={MAX.lineage}
            description="未填時官網不顯示這一項。"
            error={fieldError(errors, 'lineage')}
            readOnly={readOnly}
          />
        </div>
      </FormSection>

      <FormSection title="經歷">
        <RichTextField
          label="經歷"
          value={payload.bio ?? emptyRichTextDoc()}
          onChange={(bio) => set('bio', bio)}
          error={fieldError(errors, 'bio')}
          readOnly={readOnly}
          // 官網把經歷放在道長姓名（標題）下方的窄欄，不放標題與圖片；肖像另在下方設定
          allowHeadings={false}
          allowImages={false}
          description="道長的修行與服務經歷，請以宮方提供的資料為準。官網顯示在道長姓名下方，逐條列出時可用清單。第一段整段設成粗體（40 字以內）會放大成開場句，首頁也會顯示；最後一段以「——」開頭會當成署名。"
          placeholder="例如：師承、入道年份、修行經歷、主持過的科儀與服務項目"
        />
      </FormSection>

      <FormSection title="肖像">
        <ContentMediaPicker
          label="肖像"
          value={payload.image}
          onChange={(image) => set('image', image)}
          error={fieldError(errors, 'image')}
          description="直式照片效果最好；可調整焦點，讓臉部不被裁切。"
          aspect="portrait"
          previews={USAGE_PREVIEWS.priest}
          readOnly={readOnly}
        />
      </FormSection>
    </div>
  )
}
