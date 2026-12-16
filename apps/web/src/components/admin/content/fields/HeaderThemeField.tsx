import { useId, useState } from 'react'
import { Menu, MessageCircle } from 'lucide-react'
import {
  HEADER_THEME_LABELS,
  HEADER_THEME_PRESET_OPTIONS,
  SITE_COLORS,
  headerThemeBackground,
  headerThemeStyle,
  isHexColor,
  resolveHeaderTheme,
  type HeaderPalette,
  type HeaderThemePreset,
} from '../../../../lib/headerTheme'
import Seal from '../../../ui/Seal'
import FormField from '../../ui/FormField'
import { fieldError } from '../model/issues'
import type { SiteHeaderTheme } from '../model/payloads'

const HEX_HINT = '請輸入 # 加 6 位色碼，例如 #3a2f2a'

/** 「自訂」還沒選好底色時的色塊：多色漸層，表示可以選任何顏色 */
const ANY_COLOR_SWATCH = 'conic-gradient(#b23a2e, #e6cf9c, #6f8f5e, #3d5a80, #262220, #b23a2e)'

/** 預覽用的選單項目；第一項當作目前所在的頁面 */
const PREVIEW_NAV = ['首頁', '關於本宮', '服務項目', '法會活動']

interface ThemeOption {
  preset: HeaderThemePreset
  label: string
  description: string
  /** 色塊顏色；null 表示還沒選（自訂） */
  swatch: string | null
}

/** 色碼輸入：前後空白、大小寫都接受，少打 # 也補上；不合格回傳 null */
function normalizeHex(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase()
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
  return isHexColor(withHash) ? withHash : null
}

/** 配色的白話說明：底色太深或太特別時，哪些顏色自動換掉了 */
function paletteNotes(palette: HeaderPalette | null): string[] {
  if (palette === null) return []
  const notes: string[] = []
  if (palette.accentSource === 'gold') notes.push('這個底色上朱紅不夠清楚，目前頁面標示、LINE 按鈕和印章改用淡金色。')
  if (palette.accentSource === 'text') notes.push('這個底色上朱紅和淡金都不夠清楚，目前頁面標示、LINE 按鈕和印章改用與文字相同的顏色。')
  if (palette.pureText) notes.push(`為了看得清楚，文字改用純${palette.dark ? '白' : '黑'}。`)
  return notes
}

interface CustomColorFieldProps {
  value: string
  onChange: (next: string) => void
  error?: string
  readOnly: boolean
}

/**
 * 自訂底色：色盤或直接輸入色碼。
 * 輸入中途不合格（打到一半、打錯字）時只在欄位顯示提示，不寫回 payload，避免自動儲存送出後端一定會拒絕的值；
 * 合格的色碼一律以小寫保存，畫面上保留使用者打的寫法，離開欄位後再換成保存的寫法。
 */
function CustomColorField({ value, onChange, error, readOnly }: CustomColorFieldProps) {
  const [pending, setPending] = useState<string | null>(null)
  const saved = isHexColor(value) ? value.trim().toLowerCase() : null
  const text = pending ?? value
  const hint = normalizeHex(text) === null ? HEX_HINT : undefined

  function handleText(raw: string) {
    setPending(raw)
    const next = normalizeHex(raw)
    if (next !== null && next !== saved) onChange(next)
  }

  return (
    <FormField
      label="自訂底色"
      required
      description="用色盤挑選，或直接輸入色碼（# 加 6 位英文或數字）。"
      error={error ?? hint}
      className="border-l-2 border-line-strong pl-4"
    >
      {(control) => (
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="color"
            aria-label="用色盤挑選自訂底色"
            value={saved ?? SITE_COLORS.paper}
            disabled={readOnly}
            onChange={(e) => {
              setPending(null)
              onChange(e.target.value.toLowerCase())
            }}
            className="h-[3.25rem] w-16 shrink-0 cursor-pointer rounded-[2px] border border-line-strong bg-white p-1 disabled:cursor-not-allowed"
          />
          <input
            {...control}
            type="text"
            value={text}
            readOnly={readOnly}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            placeholder="#3a2f2a"
            onChange={(e) => handleText(e.target.value)}
            // 離開欄位：合格的色碼改顯示保存的寫法（小寫）；不合格的保留，繼續提示
            onBlur={() => {
              if (pending !== null && normalizeHex(pending) !== null) setPending(null)
            }}
            className="field w-40"
          />
        </div>
      )}
    </FormField>
  )
}

/** 頂端列的縮小預覽：沿用官網頁首的元件樣式，在外層覆寫顏色變數，看起來與官網相同 */
function HeaderPreview({ palette, caption }: { palette: HeaderPalette | null; caption: string }) {
  return (
    <figure className="@container">
      <div aria-hidden="true" style={headerThemeStyle(palette)} className="flex min-h-16 items-center justify-between gap-4 border border-line bg-paper px-4 text-ink select-none">
        <span className="flex shrink-0 items-center gap-2.5">
          <Seal className="size-8 p-1 text-[0.6875rem]" />
          <span className="flex flex-col leading-tight">
            <span className="font-serif text-[0.9375rem] font-semibold tracking-[0.14em]">南天宮道士壇</span>
            <span className="mt-0.5 text-[0.6875rem] tracking-[0.42em] text-ink-muted">禾光道室</span>
          </span>
        </span>
        <span className="hidden items-center gap-6 text-[0.9375rem] @2xl:flex">
          {PREVIEW_NAV.map((label, index) =>
            index === 0 ? (
              // 目前所在頁面：與官網相同的強調色字與底線（預覽不是連結，不用 aria-current）
              <span key={label} className="nav-link text-vermilion">
                {label}
                <span className="absolute right-[0.14em] bottom-[0.15rem] left-0 h-px bg-vermilion" />
              </span>
            ) : (
              <span key={label} className="nav-link">
                {label}
              </span>
            ),
          )}
        </span>
        <span className="flex items-center gap-2">
          <span className="btn btn-line hidden min-h-9 gap-1.5 px-3 text-sm @md:inline-flex">
            <MessageCircle size={15} aria-hidden="true" />
            LINE 諮詢
          </span>
          <Menu size={22} strokeWidth={1.5} aria-hidden="true" className="@2xl:hidden" />
        </span>
      </div>
      <figcaption className="mt-2 text-[0.9375rem] text-ink-muted">{caption}</figcaption>
    </figure>
  )
}

interface Props {
  value: SiteHeaderTheme
  onChange: (next: SiteHeaderTheme) => void
  errors: Record<string, string>
  readOnly: boolean
}

/**
 * 官網頂端列配色：四組預設底色或自訂底色，附即時預覽。
 * 字、按鈕、印章的顏色由 lib/headerTheme 依底色自動搭配，這裡只選底色。
 */
export default function HeaderThemeField({ value, onChange, errors, readOnly }: Props) {
  const id = useId()
  const custom = value.preset === 'CUSTOM'
  const customError = fieldError(errors, 'headerTheme.customColor')
  // 沒有選「自訂」時看不到自訂底色欄位，它的錯誤改顯示在整組選項下方
  const groupError = errors.headerTheme ?? fieldError(errors, 'headerTheme.preset') ?? (custom ? undefined : customError)
  const customSwatch = isHexColor(value.customColor) ? value.customColor.trim().toLowerCase() : null
  const palette = resolveHeaderTheme({ preset: value.preset, customColor: value.customColor || null })
  const notes = paletteNotes(palette)

  const options: ThemeOption[] = [
    ...HEADER_THEME_PRESET_OPTIONS.map((option) => ({ preset: option.preset, label: option.label, description: option.description, swatch: option.background })),
    { preset: 'CUSTOM', label: HEADER_THEME_LABELS.CUSTOM, description: '自己挑選底色，字和按鈕的顏色一樣自動搭配', swatch: customSwatch },
  ]

  function choose(preset: HeaderThemePreset) {
    if (preset === 'CUSTOM' && customSwatch === null) {
      // 第一次選自訂：色盤從目前的底色開始，方便微調
      onChange({ preset, customColor: headerThemeBackground({ preset: value.preset, customColor: null }) ?? SITE_COLORS.paper })
      return
    }
    // 改回預設配色時保留自訂底色，之後可以再切回來
    onChange({ ...value, preset })
  }

  const caption =
    custom && customSwatch === null
      ? '預覽：還沒有選好自訂底色，先顯示原本的米白。'
      : `預覽：選「${HEADER_THEME_LABELS[value.preset]}」時官網頂端列的樣子（選單項目與寬度依實際畫面而定）。`

  return (
    <>
      <fieldset
        aria-describedby={groupError ? `${id}-error` : undefined}
        aria-invalid={groupError ? true : undefined}
        tabIndex={groupError ? -1 : undefined}
        className="flex min-w-0 flex-col gap-4"
      >
        <legend className="font-medium">頂端列配色</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {options.map((option) => {
            const optionId = `${id}-${option.preset}`
            return (
              <label
                key={option.preset}
                className={`flex min-h-16 items-start gap-3 border border-line-strong bg-white px-3 py-3 has-checked:border-vermilion has-checked:bg-[#fbf3f1] ${
                  readOnly ? 'cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name={`${id}-preset`}
                  value={option.preset}
                  checked={value.preset === option.preset}
                  disabled={readOnly}
                  onChange={() => choose(option.preset)}
                  aria-labelledby={`${optionId}-name`}
                  aria-describedby={`${optionId}-description`}
                  className="mt-1 size-4 shrink-0 accent-vermilion"
                />
                <span
                  aria-hidden="true"
                  className="size-9 shrink-0 rounded-[2px] border border-line-strong"
                  style={{ background: option.swatch ?? ANY_COLOR_SWATCH }}
                />
                <span className="min-w-0">
                  <span id={`${optionId}-name`} className="block font-medium">
                    {option.label}
                    {option.preset === 'PAPER' && (
                      <>
                        {' '}
                        <span className="text-sm font-normal text-ink-muted">預設</span>
                      </>
                    )}
                  </span>
                  <span id={`${optionId}-description`} className="mt-0.5 block text-[0.9375rem] leading-snug text-ink-muted">
                    {option.description}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
        {custom && (
          <CustomColorField value={value.customColor} onChange={(customColor) => onChange({ ...value, customColor })} error={customError} readOnly={readOnly} />
        )}
        {groupError && (
          <p id={`${id}-error`} className="text-[0.9375rem] text-vermilion">
            {groupError}
          </p>
        )}
      </fieldset>

      <div>
        <HeaderPreview palette={palette} caption={caption} />
        <div aria-live="polite">
          {notes.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1 text-[0.9375rem] text-ink-soft">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  )
}
