// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PublicSite } from '../../lib/public-content/types'
import { testSite } from '../../test-support/fixtures'
import { renderWithProviders } from '../../test-support/render'
import ContactView from './ContactView'

/* 聯絡交通頁：內容都由網站設定衍生，沒有填的項目不顯示（happy-dom 不載入地圖 iframe，會印出 NotSupportedError，不影響結果） */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderContact(info: Partial<PublicSite['info']> = {}) {
  return renderWithProviders(<ContactView />, { admin: null, site: { ...testSite, info: { ...testSite.info, ...info } } })
}

const terms = () => screen.getAllByRole('term').map((term) => term.textContent)

describe('ContactView：聯絡交通', () => {
  it('頁首有地址、樓層、電話、導航與 LINE', () => {
    renderContact({ floor: '2樓' })
    const hero = screen.getByRole('region', { name: '聯絡交通' })
    expect(within(hero).getByRole('heading', { level: 1, name: '聯絡交通' })).toBeTruthy()
    expect(hero.textContent).toContain('測試路1號')
    expect(within(hero).getByText('2樓')).toBeTruthy()
    expect(within(hero).getByRole('link', { name: '02-2345-6789' }).getAttribute('href')).toBe('tel:+886223456789')
    expect(within(hero).getByRole('link', { name: /開始導航/ }).getAttribute('href')).toBe('https://maps.example.test/dir')
    expect(within(hero).getByRole('link', { name: /LINE 諮詢/ }).getAttribute('href')).toBe(testSite.info.lineUrl)
    expect(within(hero).getByRole('img', { name: '測試宮・測試道室的神壇' })).toBeTruthy()
  })

  it('有開放時間時顯示開放時間，沒有時請信眾先約時間', () => {
    renderContact()
    expect(screen.getByText('參訪前，請先來電或用 LINE 約時間。')).toBeTruthy()
    cleanup()
    renderContact({ openingHours: '每日 09:00–17:00' })
    expect(screen.getByText('開放時間：每日 09:00–17:00')).toBeTruthy()
    expect(screen.queryByText(/請先來電/)).toBeNull()
  })

  it('依序列出開車、捷運、抵達、社群；停車門牌附導航', () => {
    renderContact({
      floor: '2樓',
      parking: '測試街168巷2號收費停車場',
      mrt: '捷運松山新店線（綠線）景美站3號出口，步行約10分鐘',
      instagramAccounts: [
        { label: '道士', url: 'https://www.instagram.com/a', handle: '@a' },
        { label: '南天宮', url: 'https://www.instagram.com/b', handle: '@b' },
      ],
      facebookAccounts: [{ label: '南天宮', url: 'https://www.facebook.com/c', handle: 'c' }],
    })
    expect(terms()).toEqual(['開車', '捷運', '抵達', '社群'])
    const travel = screen.getByRole('region', { name: '交通方式' })
    const parking = within(travel).getByRole('link', { name: /導航到停車場/ }).getAttribute('href') ?? ''
    expect(new URL(parking).searchParams.get('destination')).toBe('台北市測試區測試街168巷2號')
    expect(travel.textContent).toContain('景美站3號出口，步行約10分鐘')
    expect(within(travel).getByText('松山新店線（綠線）')).toBeTruthy()
    expect(travel.textContent).toContain('請按門鈴，上2樓')
    expect(within(travel).getByRole('link', { name: /Instagram\s*道士/ }).getAttribute('href')).toBe('https://www.instagram.com/a')
    expect(within(travel).getByRole('link', { name: /Instagram\s*南天宮/ }).getAttribute('href')).toBe('https://www.instagram.com/b')
    expect(within(travel).getByRole('link', { name: /Facebook\s*南天宮/ }).getAttribute('href')).toBe('https://www.facebook.com/c')
    expect(within(travel).getByTitle('測試宮・測試道室位置地圖').getAttribute('src')).toBe('https://maps.example.test/embed')
  })

  it('沒有填停車、捷運、社群、樓層時只留抵達，也沒有「尚未公布」', () => {
    const { container } = renderContact()
    expect(terms()).toEqual(['抵達'])
    expect(screen.getByText('請按門鈴')).toBeTruthy()
    expect(screen.getByText('門牌是測試路1號')).toBeTruthy()
    expect(container.textContent).not.toMatch(/尚未|洽詢|null/)
  })

  it('停車文字沒有門牌時不附導航連結', () => {
    renderContact({ parking: '附近有收費停車場' })
    expect(screen.getByText('附近有收費停車場')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /導航到停車場/ })).toBeNull()
  })

  it.each(['load', 'error'] as const)('頁首照片下載結束（%s）才進場，之前維持隱藏', (event) => {
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false)
    renderContact()
    const photo = screen.getByRole('img', { name: /的神壇$/ })
    expect(photo.dataset.loaded).toBeUndefined()
    fireEvent[event](photo)
    expect(photo.dataset.loaded).toBe('true')
  })

  it('頁首照片在畫面接手前就已下載完（快取）：掛載後直接進場', () => {
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    renderContact()
    expect(screen.getByRole('img', { name: /的神壇$/ }).dataset.loaded).toBe('true')
  })

  it('不再顯示 LINE QR Code', () => {
    renderContact()
    expect(screen.queryByRole('img', { name: /QR/ })).toBeNull()
  })
})
