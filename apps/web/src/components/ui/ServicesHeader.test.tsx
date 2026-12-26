// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { ServicesBanner } from '../../lib/public-content/types'
import ServicesHeader from './ServicesHeader'

/* 服務項目頁的頁首：有照片時是橫幅，沒有照片時是一般標題；兩種都有「立即預約」 */

// happy-dom 不會下載圖片：當作還在載入，避免掛載後被判定為載入失敗
beforeEach(() => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const IMAGE: NonNullable<ServicesBanner['image']> = {
  mediaId: '0b8a6f0e-3f63-4c0e-9a57-0a4f8f0f1c11',
  src: '/media/0b8a6f0e-3f63-4c0e-9a57-0a4f8f0f1c11/w1600',
  srcSet: [
    { url: '/media/0b8a6f0e-3f63-4c0e-9a57-0a4f8f0f1c11/w960', width: 640 },
    { url: '/media/0b8a6f0e-3f63-4c0e-9a57-0a4f8f0f1c11/w1600', width: 1067 },
  ],
  width: 1600,
  height: 2400,
  alt: '魁星老爺神像',
  focalX: 0.5,
  focalY: 0.1,
  zoom: 1,
}
const show = (banner: ServicesBanner, props: { count?: number; level?: 1 | 2 } = {}) =>
  render(
    <MemoryRouter>
      <ServicesHeader banner={banner} {...props} />
    </MemoryRouter>,
  )

describe('ServicesHeader', () => {
  it.each([
    ['有照片', IMAGE],
    ['沒有照片', null],
  ])('%s：只有一個 h1，立即預約連到線上預約', (_, image) => {
    show({ image, text: null }, { count: 5 })
    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual(['服務項目'])
    expect(screen.getByRole('link', { name: '立即預約' }).getAttribute('href')).toBe('/appointment')
    expect(screen.getByText('以下五項服務的辦理方式、日期與費用，都可以先透過官方 LINE 或電話詢問。')).toBeTruthy()
  })

  it('有照片時顯示橫幅，照片立即載入；沒有照片時不留空的橫幅', () => {
    const { container } = show({ image: IMAGE, text: null })
    const photo = container.querySelector<HTMLImageElement>('.page-banner img')
    expect(photo?.getAttribute('src')).toBe('/media/0b8a6f0e-3f63-4c0e-9a57-0a4f8f0f1c11/w1600')
    expect(photo?.getAttribute('loading')).toBe('eager')
    cleanup()
    expect(show({ image: null, text: null }).container.querySelector('.page-banner, img')).toBeNull()
  })

  it('照片下載完才開始進場動畫（由 data-loaded 觸發）', () => {
    const photo = show({ image: IMAGE, text: null }).container.querySelector<HTMLImageElement>('.page-banner-photo img')
    if (!photo) throw new Error('找不到橫幅照片')
    expect(photo.dataset.loaded).toBeUndefined()
    fireEvent.load(photo)
    expect(photo.dataset.loaded).toBe('true')
  })

  it('後台填的說明文字取代預設說明，保留換行', () => {
    show({ image: IMAGE, text: '每月都有科儀\n歡迎詢問' }, { count: 5 })
    const text = screen.getByText(/每月都有科儀/)
    expect(text.textContent).toBe('每月都有科儀\n歡迎詢問')
    expect(text.className).toContain('whitespace-pre-line')
    expect(screen.queryByText(/以下五項服務/)).toBeNull()
  })

  it.each([
    ['有照片', IMAGE],
    ['沒有照片', null],
  ])('草稿預覽和其他內容排在一起時用 h2，不寫服務數量（%s）', (_, image) => {
    show({ image, text: null }, { level: 2 })
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: '服務項目' })).toBeTruthy()
    expect(screen.getByText(/^服務的辦理方式/)).toBeTruthy()
  })
})
