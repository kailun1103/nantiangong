import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  HEADER_THEME_PRESET_OPTIONS,
  SITE_COLORS,
  TEXT_CONTRAST,
  contrastRatio,
  headerPalette,
  headerThemeColor,
  headerThemeStyle,
  isHexColor,
  resolveHeaderTheme,
  type HeaderPalette,
} from './headerTheme'

/** 頂端列上會出現的文字與按鈕，都要達到一般文字 4.5:1 */
function expectReadable(palette: HeaderPalette) {
  const { background } = palette
  expect(contrastRatio(palette.text, background), `${background} 文字`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
  expect(contrastRatio(palette.muted, background), `${background} 小字`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
  expect(contrastRatio(palette.accent, background), `${background} 強調色`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
  expect(contrastRatio(palette.onAccent, palette.accent), `${background} 強調色底上的字`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
  expect(contrastRatio(palette.onAccent, palette.accentHover), `${background} 滑過時的字`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
}

describe('headerPalette：依底色自動搭配', () => {
  it('四組預設都看得清楚，搭配符合設計', () => {
    for (const option of HEADER_THEME_PRESET_OPTIONS) expectReadable(headerPalette(option.background))
    const [paper, sand, ink, vermilion] = HEADER_THEME_PRESET_OPTIONS.map((option) => headerPalette(option.background))
    // 淺色底：深灰字、朱紅按鈕、白字
    for (const light of [paper, sand]) {
      expect(light).toMatchObject({ text: SITE_COLORS.ink, accent: SITE_COLORS.vermilion, accentHover: SITE_COLORS.vermilionDeep, onAccent: '#ffffff', dark: false, accentSource: 'vermilion' })
    }
    // 深墨與朱紅：米白字、淡金按鈕與印章
    for (const dark of [ink, vermilion]) {
      expect(dark).toMatchObject({ text: SITE_COLORS.paper, accentSource: 'gold', dark: true, pureText: false })
    }
  })

  it('任何底色都看得清楚（以 4,096 種顏色檢查）', () => {
    const steps = Array.from({ length: 16 }, (_, i) => i * 17)
    for (const r of steps) {
      for (const g of steps) {
        for (const b of steps) {
          const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`
          expectReadable(headerPalette(hex))
        }
      }
    }
  })

  it('原本的深灰、米白都不夠清楚的中間色，字改純黑或純白', () => {
    const gray = headerPalette('#777777')
    expect(gray.pureText).toBe(true)
    expect(['#000000', '#ffffff']).toContain(gray.text)
    // 朱紅與淡金都不夠清楚時，強調色與字同色，強調色底上的字用底色（反白）
    expect(gray).toMatchObject({ accentSource: 'text', accent: gray.text, onAccent: '#777777' })
  })

  it('大寫色碼也能計算，結果一律小寫', () => {
    expect(headerPalette('#1F4D3A').background).toBe('#1f4d3a')
  })
})

describe('resolveHeaderTheme：設定 → 頂端列配色', () => {
  it('米白維持原本的樣子，不覆寫任何顏色', () => {
    expect(resolveHeaderTheme({ preset: 'PAPER', customColor: null })).toBeNull()
    expect(resolveHeaderTheme(undefined)).toBeNull()
    expect(headerThemeStyle(null)).toBeUndefined()
  })

  it('預設組合用各自的底色；自訂用自訂色碼', () => {
    expect(resolveHeaderTheme({ preset: 'INK', customColor: null })?.background).toBe('#262220')
    expect(resolveHeaderTheme({ preset: 'CUSTOM', customColor: '#3A5F8F' })?.background).toBe('#3a5f8f')
  })

  it('自訂卻沒有合格色碼時維持米白', () => {
    expect(resolveHeaderTheme({ preset: 'CUSTOM', customColor: null })).toBeNull()
    expect(resolveHeaderTheme({ preset: 'CUSTOM', customColor: 'red' })).toBeNull()
  })

  it('覆寫頂端列裡用到的全站顏色變數', () => {
    const style = headerThemeStyle(resolveHeaderTheme({ preset: 'VERMILION', customColor: null })) as Record<string, string>
    expect(style).toMatchObject({
      '--color-paper': SITE_COLORS.vermilionDeep,
      '--color-ink': SITE_COLORS.paper,
      '--color-vermilion': '#e6cf9c',
      colorScheme: 'dark',
    })
  })

  it('手機瀏覽器網址列顏色跟著底色', () => {
    expect(headerThemeColor({ preset: 'PAPER', customColor: null })).toBe(SITE_COLORS.paper)
    expect(headerThemeColor({ preset: 'SAND', customColor: null })).toBe('#f2ede5')
    expect(headerThemeColor({ preset: 'CUSTOM', customColor: '#1f4d3a' })).toBe('#1f4d3a')
    expect(headerThemeColor(null)).toBe(SITE_COLORS.paper)
  })

  it('isHexColor 只接受 # 加 6 位色碼', () => {
    for (const ok of ['#3a2f2a', '#3A2F2A', ' #3a2f2a ']) expect(isHexColor(ok), ok).toBe(true)
    for (const bad of ['3a2f2a', '#fff', '#3a2f2a0', 'red', '']) expect(isHexColor(bad), bad).toBe(false)
  })
})

describe('SITE_COLORS', () => {
  it('與 index.css 的全站顏色相同（米白維持原樣時不覆寫，兩邊不一致會讓預設配色走樣）', () => {
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const token = (name: string) => new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(css)?.[1]?.toLowerCase()
    expect(token('paper')).toBe(SITE_COLORS.paper)
    expect(token('ink')).toBe(SITE_COLORS.ink)
    expect(token('ink-muted')).toBe(SITE_COLORS.inkMuted)
    expect(token('line')).toBe(SITE_COLORS.line)
    expect(token('vermilion')).toBe(SITE_COLORS.vermilion)
    expect(token('vermilion-deep')).toBe(SITE_COLORS.vermilionDeep)
  })
})
