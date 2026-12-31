// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { PriestView } from '../../lib/public-content/types'
import { testSite } from '../../test-support/fixtures'
import { renderWithProviders } from '../../test-support/render'
import PriestFeature from './PriestFeature'

/* 首頁道長卡片：姓名、法號宗派、開場句與兩個連結 */

afterEach(cleanup)

const paragraph = (text: string, bold = false) => ({
  type: 'paragraph',
  content: [{ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) }],
})

const priest: PriestView = {
  slug: 'p1',
  name: '測試姓名',
  daoName: '測試法號',
  lineage: '測試道派',
  bio: { type: 'doc', content: [paragraph('測試開場，測試一句話。', true), paragraph('測試內文。')] },
  image: null,
}

const renderPriest = (overrides: Partial<PriestView> = {}) => {
  renderWithProviders(<PriestFeature priest={{ ...priest, ...overrides }} />, { admin: null, site: testSite })
  return screen.getByRole('region', { name: /測試姓名\s*道長/ })
}

describe('PriestFeature：首頁精選道長', () => {
  it('顯示法號、宗派與開場句，不重複內文', () => {
    const card = renderPriest()
    expect(within(card).getAllByRole('term').map((term) => term.textContent)).toEqual(['法號', '宗派'])
    expect(within(card).getAllByRole('definition').map((item) => item.textContent)).toEqual(['測試法號', '測試道派'])
    expect(card.textContent).toContain('測試開場，測試一句話。')
    expect(card.textContent).not.toContain('測試內文。')
  })

  it('LINE 諮詢另開視窗，道長介紹連到關於頁的段落', () => {
    const card = renderPriest()
    const line = within(card).getByRole('link', { name: /LINE 諮詢/ })
    expect(line.getAttribute('href')).toBe(testSite.info.lineUrl)
    expect(line.getAttribute('target')).toBe('_blank')
    expect(within(card).getByRole('link', { name: '道長介紹' }).getAttribute('href')).toBe('/about#priest')
  })

  it('沒有開場句時改用經歷摘要；法號、宗派未填時不顯示', () => {
    const card = renderPriest({ daoName: null, lineage: null, bio: { type: 'doc', content: [paragraph('測試內文。')] } })
    expect(card.textContent).toContain('測試內文。')
    expect(within(card).queryByRole('term')).toBeNull()
  })

  it('沒有經歷時顯示聯繫說明', () => {
    expect(renderPriest({ bio: null }).textContent).toContain('歡迎與本宮聯繫。')
  })
})
