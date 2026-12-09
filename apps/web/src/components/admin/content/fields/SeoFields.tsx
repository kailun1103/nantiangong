import FormField from '../../ui/FormField'
import ContentMediaPicker from './ContentMediaPicker'
import { fieldError } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import { charCount } from '../model/validation'
import { USAGE_PREVIEWS, type ContentMediaRef } from '../model/media'

export interface SeoValue {
  title: string
  description: string
  ogImage: ContentMediaRef | null
}

interface Props {
  value: SeoValue
  onChange: (next: SeoValue) => void
  /** 欄位錯誤；路徑以 seo. 開頭 */
  errors: Record<string, string>
  /** 未填時衍生的標題與描述（顯示給使用者參考） */
  fallbackTitle: string
  fallbackDescription: string
  readOnly?: boolean
}

/** 單頁 SEO 覆寫：標題、描述與分享圖；未填時由已發布標題、摘要與站台設定衍生 */
export default function SeoFields({ value, onChange, errors, fallbackTitle, fallbackDescription, readOnly = false }: Props) {
  const limits = CONTENT_LIMITS
  return (
    <fieldset className="flex min-w-0 flex-col gap-5 border border-line bg-paper px-4 py-5 md:px-5">
      <legend className="px-1 font-serif text-lg font-semibold tracking-[0.06em]">搜尋與分享（SEO）</legend>
      <p className="-mt-2 text-[0.9375rem] text-ink-muted">都可以不填；未填時由標題、摘要與網站預設分享圖產生。</p>
      <FormField
        label="SEO 標題"
        error={fieldError(errors, 'seo.title')}
        description={`未填時使用：${fallbackTitle || '（標題）'}`}
        count={{ value: charCount(value.title), max: limits.seoTitle }}
      >
        {(control) => (
          <input
            {...control}
            type="text"
            readOnly={readOnly}
            value={value.title}
            onChange={(e) => onChange({ ...value, title: e.target.value })}
            className="field"
          />
        )}
      </FormField>
      <FormField
        label="SEO 描述"
        error={fieldError(errors, 'seo.description')}
        description={`搜尋結果與分享時的說明。未填時使用：${fallbackDescription || '（摘要）'}`}
        count={{ value: charCount(value.description), max: limits.seoDescription }}
      >
        {(control) => (
          <textarea
            {...control}
            rows={3}
            readOnly={readOnly}
            value={value.description}
            onChange={(e) => onChange({ ...value, description: e.target.value })}
            className="field resize-y"
          />
        )}
      </FormField>
      <ContentMediaPicker
        label="分享圖（OG）"
        description="分享到 LINE、Facebook 時顯示的圖片；未選時使用網站預設分享圖。"
        value={value.ogImage}
        error={fieldError(errors, 'seo.ogImage')}
        onChange={(ogImage) => onChange({ ...value, ogImage })}
        aspect="hero"
        previews={USAGE_PREVIEWS.og}
        readOnly={readOnly}
      />
    </fieldset>
  )
}
