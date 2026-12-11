import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { emptyRichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import FormField from '../../ui/FormField'
import ContentMediaPicker from '../fields/ContentMediaPicker'
import { USAGE_PREVIEWS } from '../model/media'
import FormSection from '../fields/FormSection'
import RichTextField from '../fields/RichTextField'
import SlugField from '../fields/SlugField'
import TextField from '../fields/TextField'
import { fieldError } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import type { KindFormProps } from '../model/entry'
import { DEITY_CATEGORIES, DEITY_CATEGORY_LABELS, type DeityCategory, type DeityPayload } from '../model/payloads'

const MAX = CONTENT_LIMITS.deity

const CATEGORY_NOTES: Record<DeityCategory, string> = {
  MAIN: '本宮主祀；另需填奉祀數量與祖廟，並在宮廟資料選為主祀神明。',
  COMPANION: '陪祀神明，在「關於本宮」的陪祀區塊依順序顯示。',
  GUARDIAN: '護法將帥，在「關於本宮」的護法區塊依順序顯示。',
}

function isDeityCategory(value: string): value is DeityCategory {
  return DEITY_CATEGORIES.some((category) => category === value)
}

interface CountFieldProps {
  label: string
  value: number | null
  onChange: (next: number | null) => void
  min: number
  max: number
  unit: string
  description?: ReactNode
  error?: string
  readOnly: boolean
}

/**
 * 可留空的整數欄位：輸入中途不合規（空白以外的非整數、超出範圍）時只在欄位顯示提示，
 * 不寫回 payload，避免自動儲存送出後端一定會拒絕的值。
 */
function CountField({ label, value, onChange, min, max, unit, description, error, readOnly }: CountFieldProps) {
  const [pending, setPending] = useState<string | null>(null)
  const text = pending ?? (value === null ? '' : String(value))
  const hint = pending !== null ? `請輸入 ${min}–${max} 的整數，或留空` : undefined

  function handleChange(raw: string) {
    const trimmed = raw.trim()
    if (trimmed === '') {
      setPending(null)
      onChange(null)
      return
    }
    const parsed = Number(trimmed)
    if (Number.isInteger(parsed) && parsed >= min && parsed <= max) {
      setPending(null)
      onChange(parsed)
    } else {
      setPending(raw)
    }
  }

  return (
    <FormField label={label} description={description} error={error ?? hint}>
      {(control) => (
        <div className="flex items-center gap-2">
          <input
            {...control}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={1}
            value={text}
            readOnly={readOnly}
            onChange={(e) => handleChange(e.target.value)}
            className="field w-32"
          />
          <span className="text-ink-soft">{unit}</span>
        </div>
      )}
    </FormField>
  )
}

/** 神明與護法：分類、名稱、介紹與照片；主祀另有奉祀數量與祖廟。顯示順序在列表的「發布排序」調整 */
export default function DeityForm({ value, onChange, errors, entry, readOnly }: KindFormProps<DeityPayload>) {
  const payload = value.payload
  const set = <K extends keyof DeityPayload>(key: K, next: DeityPayload[K]) => onChange({ ...value, payload: { ...payload, [key]: next } })
  const isMain = payload.category === 'MAIN'

  return (
    <div className="flex flex-col gap-10">
      <FormSection title="基本資料">
        <FormField label="分類" required description={CATEGORY_NOTES[payload.category]} error={fieldError(errors, 'category')}>
          {(control) => (
            <select
              {...control}
              value={payload.category}
              disabled={readOnly}
              onChange={(e) => {
                if (isDeityCategory(e.target.value)) set('category', e.target.value)
              }}
              className="field md:max-w-xs"
            >
              {DEITY_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {DEITY_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <TextField
          label="神明名稱"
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
          example="qingshui"
          error={errors.slug}
          readOnly={readOnly}
        />
      </FormSection>

      {isMain && (
        <FormSection
          title="主祀資料"
          description={
            <>
              宮廟介紹的祖廟與奉祀數量從這裡取用。宮廟要以這位神明為主祀，還需在
              <Link to="/admin/content/temple" className="text-vermilion underline underline-offset-4">
                宮廟資料
              </Link>
              選擇並發布。
            </>
          }
        >
          <div className="grid gap-6 md:grid-cols-2">
            <CountField
              label="奉祀數量"
              value={payload.statueCount}
              onChange={(statueCount) => set('statueCount', statueCount)}
              min={1}
              max={MAX.statueCountMax}
              unit="尊"
              description="未填表示尚未確認，官網顯示洽詢提示。"
              error={fieldError(errors, 'statueCount')}
              readOnly={readOnly}
            />
            <TextField
              label="祖廟"
              value={payload.ancestralTemple}
              onChange={(ancestralTemple) => set('ancestralTemple', ancestralTemple)}
              max={MAX.ancestralTemple}
              description="未填表示尚未確認，官網顯示洽詢提示。"
              error={fieldError(errors, 'ancestralTemple')}
              readOnly={readOnly}
            />
          </div>
        </FormSection>
      )}

      <FormSection title="介紹">
        <RichTextField
          label="介紹"
          value={payload.description ?? emptyRichTextDoc()}
          onChange={(description) => set('description', description)}
          error={fieldError(errors, 'description')}
          readOnly={readOnly}
          // 官網把介紹放在神明名稱（標題）下方：主祀在窄欄、陪祀與護法在小卡片，不放標題與圖片；照片另在下方設定
          allowHeadings={false}
          allowImages={false}
          description="未經宮方確認的介紹先留在草稿，發布前由主管確認內容。官網顯示在神明名稱下方，陪祀與護法是小卡片，文字宜精簡。"
          placeholder="例如：神明的由來與職掌、本宮奉祀的緣由"
        />
      </FormSection>

      <FormSection title="照片">
        <ContentMediaPicker
          label="照片"
          value={payload.image}
          onChange={(image) => set('image', image)}
          error={fieldError(errors, 'image')}
          description="請人工確認照片中的神明身分，不要只依檔名對應。"
          aspect="portrait"
          previews={
            payload.category === 'MAIN'
              ? USAGE_PREVIEWS.deityMain
              : payload.category === 'COMPANION'
                ? USAGE_PREVIEWS.deityCompanion
                : USAGE_PREVIEWS.deityGuardian
          }
          readOnly={readOnly}
        />
      </FormSection>
    </div>
  )
}
