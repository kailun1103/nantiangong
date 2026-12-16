// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import { renderWithProviders } from '../../test-support/render'
import { testSite } from '../../test-support/fixtures'
import type { HeaderThemeSetting } from '../../lib/headerTheme'
import Header from './Header'

afterEach(cleanup)

function renderHeader(headerTheme: HeaderThemeSetting) {
  renderWithProviders(<Header />, { admin: null, site: { ...testSite, headerTheme } })
  return screen.getByRole('banner')
}

describe('Header：後台設定的頂端列配色', () => {
  it('米白（預設）不覆寫任何顏色，維持原本的樣子', () => {
    const header = renderHeader({ preset: 'PAPER', customColor: null })
    expect(header.getAttribute('style')).toBeNull()
  })

  it('預設組合：在頂端列上換掉底色、字與強調色', () => {
    const header = renderHeader({ preset: 'INK', customColor: null })
    expect(header.style.getPropertyValue('--color-paper')).toBe('#262220')
    expect(header.style.getPropertyValue('--color-ink')).toBe('#faf8f5')
    expect(header.style.getPropertyValue('--color-vermilion')).toBe('#e6cf9c')
  })

  it('自訂底色：用自訂色碼，手機選單在頂端列裡一起換色', () => {
    const header = renderHeader({ preset: 'CUSTOM', customColor: '#1f4d3a' })
    expect(header.style.getPropertyValue('--color-paper')).toBe('#1f4d3a')
    expect(header.querySelector('#mobile-menu')).not.toBeNull()
  })
})
