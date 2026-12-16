// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SiteHeaderTheme } from '../model/payloads'
import HeaderThemeField from './HeaderThemeField'

/* 頂端列配色：選預設配色、自訂底色（色盤或色碼）、即時預覽與白話說明 */

afterEach(cleanup)

const GOLD_NOTE = '這個底色上朱紅不夠清楚，目前頁面標示、LINE 按鈕和印章改用淡金色。'
const TEXT_NOTE = '這個底色上朱紅和淡金都不夠清楚，目前頁面標示、LINE 按鈕和印章改用與文字相同的顏色。'
const HEX_HINT = '請輸入 # 加 6 位色碼，例如 #3a2f2a'

interface Options {
  value?: SiteHeaderTheme
  errors?: Record<string, string>
  readOnly?: boolean
}

function renderField(options: Options = {}) {
  const changes: SiteHeaderTheme[] = []
  function Harness() {
    const [value, setValue] = useState<SiteHeaderTheme>(options.value ?? { preset: 'PAPER', customColor: '' })
    return (
      <HeaderThemeField
        value={value}
        onChange={(next) => {
          changes.push(next)
          setValue(next)
        }}
        errors={options.errors ?? {}}
        readOnly={options.readOnly ?? false}
      />
    )
  }
  const user = userEvent.setup()
  render(<Harness />)
  return { user, changes, last: () => changes[changes.length - 1] }
}

const radio = (name: RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement
const hexInput = () => screen.getByLabelText(/^自訂底色/, { selector: 'input[type="text"]' }) as HTMLInputElement
const colorInput = () => screen.getByLabelText('用色盤挑選自訂底色') as HTMLInputElement
/** 預覽列（aria-hidden，帶有覆寫顏色變數的 style） */
const previewBar = () => document.querySelector('figure > div[aria-hidden="true"]') as HTMLElement

describe('HeaderThemeField 預設配色', () => {
  it('五個選項，米白標示預設且預設選取；預覽維持原本樣子、沒有額外說明', () => {
    renderField()
    expect(screen.getAllByRole('radio')).toHaveLength(5)
    expect(radio(/^米白 預設$/).checked).toBe(true)
    expect(radio(/^米白/).getAttribute('aria-describedby')).toBeTruthy()
    expect(screen.queryByLabelText('用色盤挑選自訂底色')).toBeNull()
    expect(previewBar().getAttribute('style') ?? '').not.toContain('--color-paper')
    expect(screen.queryByText(GOLD_NOTE)).toBeNull()
  })

  it('選深墨：只改配色；預覽換成深墨底色，並說明改用淡金色', async () => {
    const { user, last } = renderField()
    await user.click(radio(/^深墨/))
    expect(last()).toEqual({ preset: 'INK', customColor: '' })
    expect(radio(/^深墨/).checked).toBe(true)
    expect(previewBar().style.getPropertyValue('--color-paper')).toBe('#262220')
    expect(screen.getByText(GOLD_NOTE)).toBeTruthy()
    expect(screen.getByText(/選「深墨」時/)).toBeTruthy()
  })

  it('唯讀時選項不能操作', () => {
    renderField({ readOnly: true, value: { preset: 'CUSTOM', customColor: '#3a2f2a' } })
    for (const input of screen.getAllByRole('radio')) expect((input as HTMLInputElement).disabled).toBe(true)
    expect(colorInput().disabled).toBe(true)
    expect(hexInput().readOnly).toBe(true)
  })
})

describe('HeaderThemeField 自訂底色', () => {
  it('第一次選自訂時，以原本選的配色底色當起點；改回預設配色時保留自訂底色', async () => {
    const { user, last } = renderField({ value: { preset: 'INK', customColor: '' } })
    await user.click(radio(/^自訂/))
    expect(last()).toEqual({ preset: 'CUSTOM', customColor: '#262220' })
    expect(colorInput().value).toBe('#262220')
    expect(hexInput().value).toBe('#262220')

    await user.click(radio(/^淺米/))
    expect(last()).toEqual({ preset: 'SAND', customColor: '#262220' })
    expect(screen.queryByLabelText('用色盤挑選自訂底色')).toBeNull()

    // 已有自訂底色時切回自訂，不會被起點蓋掉
    await user.click(radio(/^自訂/))
    expect(last()).toEqual({ preset: 'CUSTOM', customColor: '#262220' })
  })

  it('從米白選自訂時，起點是米白的底色', async () => {
    const { user, last } = renderField()
    await user.click(radio(/^自訂/))
    expect(last()).toEqual({ preset: 'CUSTOM', customColor: '#faf8f5' })
  })

  it('輸入大寫色碼：保存成小寫；離開欄位後顯示保存的寫法', async () => {
    const { user, last } = renderField({ value: { preset: 'CUSTOM', customColor: '#faf8f5' } })
    await user.clear(hexInput())
    await user.type(hexInput(), '  #3A2F2A')
    expect(last()).toEqual({ preset: 'CUSTOM', customColor: '#3a2f2a' })
    expect(hexInput().value).toBe('  #3A2F2A')
    expect(hexInput().getAttribute('aria-invalid')).toBeNull()
    expect(colorInput().value).toBe('#3a2f2a')
    await user.tab()
    expect(hexInput().value).toBe('#3a2f2a')
  })

  it('少打 # 也接受', async () => {
    const { user, last } = renderField({ value: { preset: 'CUSTOM', customColor: '#faf8f5' } })
    await user.clear(hexInput())
    await user.type(hexInput(), '3a2f2a')
    expect(last()?.customColor).toBe('#3a2f2a')
  })

  it('色碼不合格時只提示、不寫回；改正後才保存', async () => {
    const { user, changes, last } = renderField({ value: { preset: 'CUSTOM', customColor: '#faf8f5' } })
    await user.clear(hexInput())
    await user.type(hexInput(), '#12g')
    expect(changes).toHaveLength(0)
    expect(screen.getByText(HEX_HINT)).toBeTruthy()
    expect(hexInput().getAttribute('aria-invalid')).toBe('true')
    // 離開欄位後仍保留打的內容與提示
    await user.tab()
    expect(hexInput().value).toBe('#12g')
    expect(screen.getByText(HEX_HINT)).toBeTruthy()

    await user.clear(hexInput())
    await user.type(hexInput(), '#123456')
    expect(changes).toHaveLength(1)
    expect(last()?.customColor).toBe('#123456')
    expect(screen.queryByText(HEX_HINT)).toBeNull()
  })

  it('用色盤選色：直接保存', () => {
    const { last } = renderField({ value: { preset: 'CUSTOM', customColor: '#faf8f5' } })
    fireEvent.input(colorInput(), { target: { value: '#112233' } })
    expect(last()).toEqual({ preset: 'CUSTOM', customColor: '#112233' })
    expect(hexInput().value).toBe('#112233')
  })

  it('舊資料選了自訂卻沒有底色：提示選色，預覽先顯示米白', () => {
    renderField({ value: { preset: 'CUSTOM', customColor: '' } })
    expect(screen.getByText(HEX_HINT)).toBeTruthy()
    expect(screen.getByText(/還沒有選好自訂底色/)).toBeTruthy()
    expect(previewBar().getAttribute('style') ?? '').not.toContain('--color-paper')
  })

  it('伺服器錯誤優先於畫面提示，標在色碼欄位', () => {
    renderField({ value: { preset: 'CUSTOM', customColor: '' }, errors: { 'headerTheme.customColor': '請選擇自訂底色，或改用其他配色' } })
    expect(screen.getByText('請選擇自訂底色，或改用其他配色')).toBeTruthy()
    expect(screen.queryByText(HEX_HINT)).toBeNull()
    expect(hexInput().getAttribute('aria-invalid')).toBe('true')
  })
})

describe('HeaderThemeField 白話說明', () => {
  it('深色底：朱紅不夠清楚，改用淡金色', () => {
    renderField({ value: { preset: 'CUSTOM', customColor: '#000000' } })
    expect(screen.getByText(GOLD_NOTE)).toBeTruthy()
    expect(screen.queryByText(/文字改用純/)).toBeNull()
  })

  it('中間色調：朱紅與淡金都不夠清楚，改用與文字相同的顏色；文字改用純黑', () => {
    renderField({ value: { preset: 'CUSTOM', customColor: '#808080' } })
    expect(screen.getByText(TEXT_NOTE)).toBeTruthy()
    expect(screen.getByText('為了看得清楚，文字改用純黑。')).toBeTruthy()
  })

  it('淺色底（淺米）不需要說明', () => {
    renderField({ value: { preset: 'SAND', customColor: '' } })
    expect(screen.queryByText(GOLD_NOTE)).toBeNull()
    expect(screen.queryByText(TEXT_NOTE)).toBeNull()
    expect(screen.queryByText(/文字改用純/)).toBeNull()
  })
})
