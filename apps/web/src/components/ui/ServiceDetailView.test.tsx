// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { ServiceDetail } from '../../lib/public-content/types'
import ServiceDetailView from './ServiceDetailView'

/* 項目格子的內容與位置；預約與聯絡按鈕：一般服務放在標題下方；有全年報名的頁面，按鈕只在全年報名裡 */

vi.mock('../../hooks/useSiteInfo', () => ({
  useSiteInfo: () => ({ lineUrl: 'https://lin.ee/x', phoneHref: 'tel:+886900000000' }),
}))

afterEach(cleanup)

const SERVICE: ServiceDetail = {
  slug: 'x',
  name: '測試服務',
  mark: '測',
  tagline: '',
  specialDateOnly: false,
  image: null,
  intro: null,
  schedule: null,
  offerings: null,
  suitableFor: [],
  preparation: [],
  duration: null,
  fee: null,
  bookingEnabled: true,
  seo: { title: null, description: null, ogImage: null },
}
const schedule = (annualSignup: string | null) => ({ title: null, note: null, groups: [], annualSignup })
const show = (patch: Partial<ServiceDetail>) =>
  render(
    <MemoryRouter>
      <ServiceDetailView service={{ ...SERVICE, ...patch }} others={[]} />
    </MemoryRouter>,
  )

const names = () => screen.getAllByRole('link').map((link) => link.textContent)

describe('ServiceDetailView 的項目格子', () => {
  const item = (name: string, patch = {}) => ({ name, description: null, when: null, fee: null, image: null, ...patch })
  const list = () => within(screen.getByRole('region', { name: '其他補財庫法事' })).getAllByRole('listitem')

  it('依後台順序一格一項；沒填的欄位不顯示，只有名稱時請人洽詢', () => {
    show({ offerings: { title: '其他補財庫法事', placement: 'BOTTOM', items: [item('造庫法事'), item('五行法補財庫', { when: '每月初一', fee: '洽詢' })] } })
    expect(list().map((li) => li.textContent)).toEqual(['造庫法事詳細資訊請洽本宮', '五行法補財庫辦理日期每月初一費用洽詢'])
  })

  it('位置：上方在服務資訊之前，下方在服務資訊之後；沒有格子時不顯示', () => {
    const order = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    show({ offerings: { title: null, placement: 'TOP', items: [item('甲')] } })
    expect(order()).toEqual(['辦理項目', '服務資訊'])
    cleanup()
    show({ offerings: { title: null, placement: 'BOTTOM', items: [item('甲')] } })
    expect(order()).toEqual(['服務資訊', '辦理項目'])
    cleanup()
    show({})
    expect(order()).toEqual(['服務資訊'])
  })
})

describe('ServiceDetailView 的預約與聯絡按鈕', () => {
  it('一般服務：標題下方依序是線上預約、LINE、電話，沒有右側欄', () => {
    show({})
    const header = within(screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement)
    expect(header.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/appointment?service=x',
      'https://lin.ee/x',
      'tel:+886900000000',
    ])
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('沒有開放線上預約：只有 LINE 與電話；有日期表但沒有全年報名時也一樣', () => {
    for (const value of [null, schedule(null)]) {
      show({ bookingEnabled: false, schedule: value })
      expect(screen.queryByRole('link', { name: '線上預約' })).toBeNull()
      expect(screen.getByRole('link', { name: /LINE 諮詢/ })).toBeTruthy()
      expect(screen.getByRole('link', { name: '撥打電話' })).toBeTruthy()
      cleanup()
    }
  })

  it('有全年報名：標題下方沒有按鈕，全年報名裡有 LINE 與線上預約', () => {
    show({ schedule: schedule('報了全年') })
    expect(names().filter((name) => /LINE|線上預約|電話/.test(name ?? ''))).toHaveLength(2)
    expect(screen.getByRole('link', { name: /LINE 報名全年/ }).getAttribute('href')).toBe('https://lin.ee/x')
    expect(screen.getByRole('link', { name: '線上預約' }).getAttribute('href')).toBe('/appointment?service=x')
  })
})
