// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import type { PublicImage } from '../../lib/public-content/image'
import type { HomeView } from '../../lib/public-content/types'
import { renderWithProviders } from '../../test-support/render'
import Hero from './Hero'

/*
 * 首頁主視覺的照片：整張圖的 srcset 含高解析整張圖 hero-full-*；
 * 有 4:3 高解析橫幅時多一個 <source> 給寬螢幕，沒有時與原本一樣只有 <img>。
 */

const id = '00000000-0000-4000-8000-0000000000aa'
const url = (variant: string) => `/media/${id}/${variant}`

const heroImage: PublicImage = {
  mediaId: id,
  alt: '南天宮外觀',
  focalX: 0.5,
  focalY: 0.38,
  zoom: 1,
  width: 5046,
  height: 7572,
  src: url('w1600'),
  srcSet: [
    { url: url('w400'), width: 400 },
    { url: url('w960'), width: 960 },
    { url: url('w1600'), width: 1599 },
    { url: url('hero-full-2400'), width: 2400 },
  ],
}

const withWide: PublicImage = {
  ...heroImage,
  wideSrcSet: [
    { url: url('hero-0380-1920'), width: 1920 },
    { url: url('hero-0380-2880'), width: 2880 },
    { url: url('hero-0380-3840'), width: 3840 },
    { url: url('hero-0380-5046'), width: 5046 },
  ],
}

function home(image: PublicImage | null): HomeView {
  return {
    heroImage: image,
    tagline: '守仁義禮智信，\n在日常裡安頓身心。',
    lead: '主祀文衡聖帝。',
    intro: null,
    primaryCta: null,
    interiorImage: null,
    sections: ['hero'],
    featuredServices: [],
    featuredPriests: [],
    seo: { title: null, description: null, ogImage: null },
  }
}

beforeEach(() => {
  // happy-dom 不會下載圖片：當作還在載入，避免掛載後被判定為載入失敗
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false)
})

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
  document.head.innerHTML = ''
})

describe('Hero 照片', () => {
  it('有橫幅：寬螢幕的 <source> 用橫幅（100vw），<img> 仍是整張圖（含 hero-full-2400）', async () => {
    renderWithProviders(<Hero home={home(withWide)} />, { admin: null })
    const img = await screen.findByRole('img', { name: '南天宮外觀' })
    const picture = img.parentElement
    expect(picture?.tagName).toBe('PICTURE')
    const source = picture?.querySelector('source')
    expect(source?.getAttribute('media')).toBe('(min-aspect-ratio: 4/3) and (min-width: 47rem)')
    expect(source?.getAttribute('sizes')).toBe('100vw')
    expect(source?.getAttribute('srcset')).toBe(
      `${url('hero-0380-1920')} 1920w, ${url('hero-0380-2880')} 2880w, ${url('hero-0380-3840')} 3840w, ${url('hero-0380-5046')} 5046w`,
    )
    expect(img.getAttribute('srcset')).toBe(`${url('w400')} 400w, ${url('w960')} 960w, ${url('w1600')} 1599w, ${url('hero-full-2400')} 2400w`)
    expect(img.getAttribute('sizes')).toContain('(max-aspect-ratio: 666/1000)')
    expect(img.getAttribute('fetchpriority')).toBe('high')
    expect(img.getAttribute('loading')).toBe('eager')
    expect(img.style.objectPosition).toBe('50% 38%')
    // 照片框的進場動畫仍在外層
    expect(img.closest('.hero-image')).not.toBeNull()
  })

  it('沒有橫幅：只有 <img>，srcset 照常含 hero-full-2400', async () => {
    renderWithProviders(<Hero home={home(heroImage)} />, { admin: null })
    const img = await screen.findByRole('img', { name: '南天宮外觀' })
    expect(img.parentElement?.tagName).toBe('DIV')
    expect(document.querySelector('picture, source')).toBeNull()
    expect(img.getAttribute('srcset')).toContain(`${url('hero-full-2400')} 2400w`)
  })

  it('高解析版載入失敗：改用一般衍生圖 w400…w1600，主視覺不會變成佔位圖', async () => {
    renderWithProviders(<Hero home={home(withWide)} />, { admin: null })
    act(() => {
      fireEvent.error(screen.getByRole('img', { name: '南天宮外觀' }))
    })
    const img = await screen.findByRole('img', { name: '南天宮外觀' })
    expect(document.querySelector('picture, source')).toBeNull()
    expect(img.getAttribute('srcset')).toBe(`${url('w400')} 400w, ${url('w960')} 960w, ${url('w1600')} 1599w`)
  })

  it('宮名旁：副標與印章同一欄（印章在副標之後、只在桌機），標題念出來仍是宮名與副標', async () => {
    renderWithProviders(<Hero home={home(heroImage)} />, { admin: null })
    const title = await screen.findByRole('heading', { level: 1 })
    const side = title.querySelector('.hero-side')
    const [sub, seal] = Array.from(side?.children ?? [])
    expect(sub?.textContent).toBeTruthy()
    expect(seal?.classList.contains('seal')).toBe(true)
    expect(seal?.getAttribute('aria-hidden')).toBe('true')
    expect(seal?.classList.contains('hidden')).toBe(true)
    expect(seal?.classList.contains('lg:grid')).toBe(true)
    // 整個主視覺只有這一枚印章，不再另外疊一枚在照片上
    expect(document.querySelectorAll('.seal')).toHaveLength(1)
  })

  it('尚無照片：維持原本排法，印章在標題外，沒有金線欄與深色漸層', async () => {
    renderWithProviders(<Hero home={home(null)} />, { admin: null })
    const title = await screen.findByRole('heading', { level: 1 })
    expect(title.querySelector('.seal')).toBeNull()
    expect(document.querySelectorAll('.seal')).toHaveLength(1)
    expect(document.querySelector('.hero-side, .hero-vignette, .hero-shade-top, .hero-scrim')).toBeNull()
  })

  it('深色漸層：四周與宮名後方、宮名一帶、文字區塊各一層', async () => {
    renderWithProviders(<Hero home={home(heroImage)} />, { admin: null })
    await screen.findByRole('img', { name: '南天宮外觀' })
    expect(document.querySelector('.hero-vignette')?.getAttribute('aria-hidden')).toBe('true')
    expect(document.querySelector('.hero-shade-top')).not.toBeNull()
    expect(document.querySelector('.hero-scrim')).not.toBeNull()
  })
})
