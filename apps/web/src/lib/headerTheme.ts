import type { CSSProperties } from 'react'

/*
 * 官網頂端列配色（含手機版選單）。後台只決定底色：四組預設，或自訂底色；
 * 字、目前頁面標示、LINE 按鈕、印章與分隔線的顏色都由這裡依底色自動搭配，
 * 保證文字與按鈕達到 WCAG AA（一般文字 4.5:1）。
 *
 * 套用方式：在頂端列元素上覆寫全站的顏色變數（--color-paper、--color-ink、--color-vermilion…），
 * 頂端列裡沿用這些變數的元件（印章、選單、按鈕、鍵盤焦點外框）就一起換色，頁面其他地方不受影響。
 * 米白是原本的樣子，不覆寫任何變數。
 */

export type HeaderThemePreset = 'PAPER' | 'SAND' | 'INK' | 'VERMILION' | 'CUSTOM'
export type HeaderThemeNamedPreset = Exclude<HeaderThemePreset, 'CUSTOM'>

/** 已發布（或草稿預覽）的頂端列配色設定 */
export interface HeaderThemeSetting {
  preset: HeaderThemePreset
  /** 自訂底色（#rrggbb）；只有 CUSTOM 時有值 */
  customColor: string | null
}

export const DEFAULT_HEADER_THEME: HeaderThemeSetting = { preset: 'PAPER', customColor: null }

/** 全站原本的顏色（與 index.css 的 @theme 相同） */
export const SITE_COLORS = {
  paper: '#faf8f5',
  ink: '#2b2b2b',
  inkMuted: '#6f675e',
  line: '#e3dbcf',
  vermilion: '#b23a2e',
  vermilionDeep: '#952e23',
} as const

/** 深色底上的強調色：淡金（紅底金字）；淺色底上朱紅不夠清楚時不使用 */
const GOLD_LIGHT = '#e6cf9c'

export interface HeaderThemePresetOption {
  preset: HeaderThemeNamedPreset
  label: string
  background: string
  description: string
}

export const HEADER_THEME_PRESET_OPTIONS: readonly HeaderThemePresetOption[] = [
  { preset: 'PAPER', label: '米白', background: SITE_COLORS.paper, description: '原本的樣子，與頁面底色相同' },
  { preset: 'SAND', label: '淺米', background: '#f2ede5', description: '與頁尾同色，比頁面略深' },
  { preset: 'INK', label: '深墨', background: '#262220', description: '深色底、米白字，按鈕與印章改用淡金' },
  { preset: 'VERMILION', label: '朱紅', background: SITE_COLORS.vermilionDeep, description: '紅底米白字，按鈕與印章改用淡金' },
]

export const HEADER_THEME_LABELS: Record<HeaderThemePreset, string> = {
  PAPER: '米白',
  SAND: '淺米',
  INK: '深墨',
  VERMILION: '朱紅',
  CUSTOM: '自訂',
}

const HEX_COLOR = /^#[0-9a-f]{6}$/

/** 色碼是否為 #rrggbb（大小寫皆可）；後台保存前會轉小寫 */
export function isHexColor(value: string): boolean {
  return HEX_COLOR.test(value.trim().toLowerCase())
}

// ---------- 對比計算（WCAG 2.x 相對亮度） ----------

function channels(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [0, 2, 4].map((start) => parseInt(value.slice(start, start + 2), 16)) as [number, number, number]
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** 兩色的對比值（1–21） */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** 由 from 往 to 混合 amount（0–1） */
function mix(from: string, to: string, amount: number): string {
  const a = channels(from)
  const b = channels(to)
  return toHex([0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * amount) as [number, number, number])
}

/** 一般文字的最低對比（WCAG AA） */
export const TEXT_CONTRAST = 4.5

// ---------- 配色 ----------

export interface HeaderPalette {
  background: string
  /** 選單文字 */
  text: string
  /** 宮名下方小字、手機選單的地址 */
  muted: string
  /** 捲動後的下緣線、手機選單的分隔線 */
  line: string
  /** 目前頁面的字與底線、LINE 按鈕、印章、鍵盤焦點外框 */
  accent: string
  /** 手機選單 LINE 按鈕滑過時的底色 */
  accentHover: string
  /** 強調色底上的字（LINE 按鈕滑過、手機選單的 LINE 按鈕） */
  onAccent: string
  /** 底色是深色（字是淺色） */
  dark: boolean
  /** 強調色的來源：原本的朱紅、淡金，或朱紅與淡金都不夠清楚時改用文字顏色 */
  accentSource: 'vermilion' | 'gold' | 'text'
  /** 字色是否換成純黑／純白（原本的深灰、米白在這個底色上都不夠清楚） */
  pureText: boolean
}

function best(background: string, candidates: readonly string[]): string {
  return candidates.reduce((winner, candidate) => (contrastRatio(candidate, background) > contrastRatio(winner, background) ? candidate : winner))
}

/**
 * 依底色自動搭配頂端列的顏色：
 * - 字：原本的深灰或米白取較清楚者；兩者都不到 4.5:1 時改純黑或純白（任何底色都至少 4.58:1）
 * - 小字：字色往底色淡化，仍維持 4.5:1；做不到就與字同色
 * - 強調色：朱紅夠清楚就用朱紅，否則試淡金，都不行就與字同色
 * - 強調色底上的字：白或深灰取較清楚者，不夠時改純黑／純白
 */
export function headerPalette(backgroundInput: string): HeaderPalette {
  const background = backgroundInput.toLowerCase()
  let text = best(background, [SITE_COLORS.ink, SITE_COLORS.paper])
  let pureText = false
  if (contrastRatio(text, background) < TEXT_CONTRAST) {
    text = best(background, ['#000000', '#ffffff'])
    pureText = true
  }
  const dark = luminance(text) > luminance(background)

  const muted = [0.3, 0.22, 0.14, 0.07].map((amount) => mix(text, background, amount)).find((c) => contrastRatio(c, background) >= TEXT_CONTRAST) ?? text
  const line = mix(background, text, dark ? 0.2 : 0.11)

  let accent = text
  let accentHover = text
  let accentSource: HeaderPalette['accentSource'] = 'text'
  if (contrastRatio(SITE_COLORS.vermilion, background) >= TEXT_CONTRAST) {
    accent = SITE_COLORS.vermilion
    accentHover = SITE_COLORS.vermilionDeep
    accentSource = 'vermilion'
  } else if (contrastRatio(GOLD_LIGHT, background) >= TEXT_CONTRAST) {
    accent = GOLD_LIGHT
    accentHover = GOLD_LIGHT
    accentSource = 'gold'
  }

  const onAccentContrast = (c: string) => Math.min(contrastRatio(c, accent), contrastRatio(c, accentHover))
  const pick = (candidates: readonly string[]) => candidates.reduce((w, c) => (onAccentContrast(c) > onAccentContrast(w) ? c : w))
  let onAccent = accentSource === 'text' ? background : pick(['#ffffff', SITE_COLORS.ink])
  if (onAccentContrast(onAccent) < TEXT_CONTRAST) onAccent = pick(['#000000', '#ffffff'])

  return { background, text, muted, line, accent, accentHover, onAccent, dark, accentSource, pureText }
}

/** 設定對應的底色；米白或設定不完整（自訂卻沒有合格色碼）時回傳 null */
export function headerThemeBackground(setting: HeaderThemeSetting | null | undefined): string | null {
  if (!setting) return null
  if (setting.preset === 'CUSTOM') return setting.customColor && isHexColor(setting.customColor) ? setting.customColor.toLowerCase() : null
  if (setting.preset === 'PAPER') return null
  return HEADER_THEME_PRESET_OPTIONS.find((option) => option.preset === setting.preset)?.background ?? null
}

/** 頂端列要套用的配色；維持原本樣子（米白）時回傳 null */
export function resolveHeaderTheme(setting: HeaderThemeSetting | null | undefined): HeaderPalette | null {
  const background = headerThemeBackground(setting)
  return background === null ? null : headerPalette(background)
}

/** 覆寫頂端列裡的全站顏色變數；null 表示不覆寫（原本的米白） */
export function headerThemeStyle(palette: HeaderPalette | null): CSSProperties | undefined {
  if (palette === null) return undefined
  return {
    '--color-paper': palette.background,
    '--color-ink': palette.text,
    '--color-ink-soft': palette.text,
    '--color-ink-muted': palette.muted,
    '--color-line': palette.line,
    '--color-line-strong': palette.line,
    '--color-vermilion': palette.accent,
    '--color-vermilion-deep': palette.accentHover,
    '--color-on-accent': palette.onAccent,
    colorScheme: palette.dark ? 'dark' : 'light',
  } as CSSProperties
}

/** 手機瀏覽器網址列顏色（meta theme-color） */
export function headerThemeColor(setting: HeaderThemeSetting | null | undefined): string {
  return headerThemeBackground(setting) ?? SITE_COLORS.paper
}
