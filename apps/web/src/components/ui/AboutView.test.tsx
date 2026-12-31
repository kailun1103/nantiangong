// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { AboutPageData } from '../../lib/public-content/types'
import { testSite } from '../../test-support/fixtures'
import { renderWithProviders } from '../../test-support/render'
import AboutView from './AboutView'

/* 關於頁：最上方是「為什麼找禾光道室」卷軸，本宮沿革排在最後；宮內照片移到沿革，沒有照片就不顯示佔位圖 */

afterEach(cleanup)

const about: AboutPageData = {
  temple: {
    principles: [],
    lineage: '測試道派',
    mainDeity: { name: '測試聖帝', statueCount: 5, ancestralTemple: '測試祖廟' },
    history: null,
    image: null,
    seo: { title: null, description: null, ogImage: null },
  },
  deities: [],
  priests: [{ slug: 'p1', name: '測試道長', daoName: null, lineage: null, bio: null, image: null }],
  description: '測試宮主祀測試聖帝。',
} as unknown as AboutPageData

const renderAbout = (overrides: Partial<AboutPageData['temple']> = {}) =>
  renderWithProviders(<AboutView {...about} temple={{ ...about.temple, ...overrides }} />, { admin: null, site: testSite })

describe('AboutView：關於本宮', () => {
  it('最上方的卷軸說明為什麼找禾光道室，四個情況都是文字', () => {
    renderAbout()
    const scroll = screen.getByRole('region', { name: /如果您是這樣，\s*很適合來禾光道室/ })
    expect(within(scroll).getByRole('heading', { level: 1 })).toBeTruthy()
    expect(scroll.textContent).toContain('為什麼找禾光道室')
    expect(within(scroll).getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      '想辦儀式，也在意規矩',
      '事情不順，卻找不到原因',
      '怕被嚇，也怕被推銷',
      '想求心安，也想把日子過好',
    ])
    // 印章是裝飾，讀屏軟體略過
    expect(within(scroll).queryAllByRole('img')).toEqual([])
  })

  it('卷軸上的吊牌連到服務項目，排在四個情況後面', () => {
    renderAbout()
    const scroll = screen.getByRole('region', { name: /如果您是這樣/ })
    const link = within(scroll).getByRole('link', { name: '看服務項目' })
    expect(link.getAttribute('href')).toBe('/services')
    const lastReason = within(scroll).getByRole('heading', { name: '想求心安，也想把日子過好' })
    expect(lastReason.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('本宮沿革是最後一個段落，段落導覽與頁面順序一致', () => {
    const { container } = renderAbout()
    const nav = screen.getByRole('navigation', { name: '本頁段落' })
    const ids = within(nav).getAllByRole('link').map((link) => link.getAttribute('href')?.slice(1))
    expect(ids).toEqual(['main-deity', 'priest', 'history'])
    expect([...container.querySelectorAll('section[id]')].map((section) => section.id)).toEqual(ids)
  })

  it('沿革顯示一句話介紹；沒有宮內照片時不留佔位圖', () => {
    renderAbout()
    const history = screen.getByRole('region', { name: '本宮沿革' })
    expect(history.textContent).toContain('測試宮主祀測試聖帝。')
    expect(within(history).queryByRole('img')).toBeNull()
  })
})
