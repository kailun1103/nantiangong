// @vitest-environment happy-dom
import type { ReactElement } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { PublicImage } from '../../lib/public-content/image'
import ImageSlot, { type WideSource } from './ImageSlot'

/*
 * 照片區塊：一般圖片只輸出 <img>；首頁主視覺有 4:3 高解析橫幅（wideSrcSet）且呼叫端給了 wide 時，
 * 輸出 <picture>，寬版面由 <source> 挑橫幅，其餘照舊由 <img> 的 srcset 挑整張圖。
 */

const id = '00000000-0000-4000-8000-000000000001'
const url = (variant: string) => `/media/${id}/${variant}`

const image: PublicImage = {
  mediaId: id,
  alt: '宮廟外觀照片',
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

const heroImage: PublicImage = {
  ...image,
  wideSrcSet: [
    { url: url('hero-0380-1920'), width: 1920 },
    { url: url('hero-0380-2880'), width: 2880 },
    { url: url('hero-0380-3840'), width: 3840 },
    { url: url('hero-0380-5046'), width: 5046 },
  ],
}

const wide: WideSource = { media: '(min-aspect-ratio: 4/3) and (min-width: 47rem)', sizes: '100vw' }
const sizes = '(min-height: 38rem) and (max-aspect-ratio: 666/1000) calc(66.64vh - 2.67rem), 100vw'
const wholeSrcSet = `${url('w400')} 400w, ${url('w960')} 960w, ${url('w1600')} 1599w, ${url('hero-full-2400')} 2400w`
// 高解析版失敗後只留一般衍生圖
const basicSrcSet = `${url('w400')} 400w, ${url('w960')} 960w, ${url('w1600')} 1599w`
const wideSrcSet = `${url('hero-0380-1920')} 1920w, ${url('hero-0380-2880')} 2880w, ${url('hero-0380-3840')} 3840w, ${url('hero-0380-5046')} 5046w`

function markup(element: ReactElement): string {
  return renderToStaticMarkup(element)
}

// happy-dom 不會真的下載圖片，<img> 一開始就是 complete、naturalWidth 0（等同載入失敗）；預設改成「還在載入」
beforeEach(() => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false)
})

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
  document.head.innerHTML = ''
})

describe('ImageSlot：寬版面的高解析橫幅', () => {
  it('有 wideSrcSet 又給了 wide：<picture> 先放 <source>（媒體條件、橫幅 srcset、sizes），<img> 仍是整張圖的 srcset', () => {
    render(<ImageSlot image={heroImage} alt="宮廟外觀" label="宮廟外觀" sizes={sizes} wide={wide} className="h-full" priority />)
    const img = screen.getByRole('img', { name: '宮廟外觀照片' })
    const picture = img.parentElement
    expect(picture?.tagName).toBe('PICTURE')
    const sources = picture?.querySelectorAll('source') ?? []
    expect(sources).toHaveLength(1)
    expect(sources[0].getAttribute('media')).toBe(wide.media)
    expect(sources[0].getAttribute('srcset')).toBe(wideSrcSet)
    expect(sources[0].getAttribute('sizes')).toBe('100vw')
    // <source> 在 <img> 前面（瀏覽器依序比對）
    expect(picture?.firstElementChild?.tagName).toBe('SOURCE')
    expect(img.getAttribute('srcset')).toBe(wholeSrcSet)
    expect(img.getAttribute('sizes')).toBe(sizes)
    expect(img.getAttribute('src')).toBe(url('w1600'))
    // 首屏主圖的屬性照舊
    expect(img.getAttribute('loading')).toBe('eager')
    expect(img.getAttribute('fetchpriority')).toBe('high')
    expect(img.style.objectPosition).toBe('50% 38%')
    expect(img.className).toContain('object-cover')
  })

  it('放大倍率照常套在 <img> 上（橫幅與整張圖用同一個焦點與倍率）', () => {
    render(<ImageSlot image={{ ...heroImage, zoom: 1.5 }} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
    const img = screen.getByRole('img', { name: '宮廟外觀照片' })
    expect(img.parentElement?.tagName).toBe('PICTURE')
    expect(img.style.scale).toBe('1.5')
    expect(img.style.transformOrigin).toBe('50% 38%')
  })

  it('沒有 wideSrcSet：即使給了 wide，輸出也與不給 wide 完全相同（只有 <img>）', () => {
    const withWide = markup(<ImageSlot image={image} alt="宮廟外觀" label="宮廟外觀" sizes={sizes} wide={wide} priority />)
    const plain = markup(<ImageSlot image={image} alt="宮廟外觀" label="宮廟外觀" sizes={sizes} priority />)
    expect(withWide).toBe(plain)
    expect(plain).not.toContain('<picture')
    expect(plain).not.toContain('<source')
    expect(plain).toContain(`srcSet="${wholeSrcSet}"`)
  })

  it('其他用到 ImageSlot 的地方（沒給 wide）：圖片就算帶著 wideSrcSet 也只輸出 <img>', () => {
    const html = markup(<ImageSlot image={heroImage} alt="宮廟外觀" label="宮廟外觀" sizes="100vw" />)
    expect(html).toBe(markup(<ImageSlot image={image} alt="宮廟外觀" label="宮廟外觀" sizes="100vw" />))
    expect(html).not.toContain('<picture')
    expect(html).not.toContain('hero-0380')
  })

  it('橫幅網址不安全的略過；全部不安全時不輸出 <picture>', () => {
    const mixed: PublicImage = {
      ...heroImage,
      wideSrcSet: [
        { url: '//evil.example/x.webp', width: 1920 },
        { url: 'javascript:alert(1)', width: 2880 },
        { url: url('hero-0380-3840'), width: 3840 },
      ],
    }
    render(<ImageSlot image={mixed} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
    const source = document.querySelector('source')
    expect(source?.getAttribute('srcset')).toBe(`${url('hero-0380-3840')} 3840w`)
    cleanup()

    const unsafe: PublicImage = { ...heroImage, wideSrcSet: [{ url: 'https://evil.example/x.webp', width: 1920 }] }
    const html = markup(<ImageSlot image={unsafe} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
    expect(html).not.toContain('<picture')
    expect(html).not.toContain('evil.example')
  })

  it('高解析版載入失敗：拿掉 <source> 與 hero-full-*，只用一般衍生圖再試一次；再失敗就顯示「照片暫時無法顯示」，不會一直重試', () => {
    render(<ImageSlot image={heroImage} alt="宮廟外觀" label="宮廟外觀" wide={wide} priority />)
    const first = screen.getByRole('img', { name: '宮廟外觀照片' })
    expect(first.parentElement?.tagName).toBe('PICTURE')
    act(() => {
      fireEvent.error(first)
    })
    const second = screen.getByRole('img', { name: '宮廟外觀照片' })
    expect(second.parentElement?.tagName).toBe('DIV')
    expect(document.querySelector('picture, source')).toBeNull()
    expect(second.getAttribute('srcset')).toBe(basicSrcSet)
    expect(second.getAttribute('srcset')).not.toContain('/hero-')
    expect(second.getAttribute('src')).toBe(url('w1600'))
    act(() => {
      fireEvent.error(second)
    })
    expect(screen.getByRole('img', { name: '宮廟外觀（照片暫時無法顯示）' })).toBeTruthy()
    expect(document.querySelector('img')).toBeNull()
  })

  it('沒有橫幅、只有 hero-full-* 時同樣只退一次：先拿掉 hero-full-*，再失敗才顯示佔位', () => {
    render(<ImageSlot image={image} alt="宮廟外觀" label="宮廟外觀" />)
    const img = screen.getByRole('img', { name: '宮廟外觀照片' })
    expect(img.getAttribute('srcset')).toBe(wholeSrcSet)
    act(() => {
      fireEvent.error(img)
    })
    const retry = screen.getByRole('img', { name: '宮廟外觀照片' })
    expect(retry.getAttribute('srcset')).toBe(basicSrcSet)
    act(() => {
      fireEvent.error(retry)
    })
    expect(screen.getByRole('img', { name: '宮廟外觀（照片暫時無法顯示）' })).toBeTruthy()
  })

  it('一般圖片（沒有高解析版）載入失敗：直接顯示「照片暫時無法顯示」，不重試', () => {
    const basic: PublicImage = { ...image, srcSet: image.srcSet.filter((source) => !source.url.includes('/hero-')) }
    render(<ImageSlot image={basic} alt="宮廟外觀" label="宮廟外觀" />)
    act(() => {
      fireEvent.error(screen.getByRole('img', { name: '宮廟外觀照片' }))
    })
    expect(screen.getByRole('img', { name: '宮廟外觀（照片暫時無法顯示）' })).toBeTruthy()
  })

  it('掛載時高解析版已經載入失敗（伺服器輸出的圖在接手前就失敗）：同樣改用一般衍生圖', () => {
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    render(<ImageSlot image={heroImage} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
    expect(document.querySelector('picture')).toBeNull()
    expect(screen.getByRole('img', { name: '宮廟外觀照片' }).getAttribute('srcset')).toBe(basicSrcSet)
  })

  it('換成另一張圖時重新使用橫幅', () => {
    const { rerender } = render(<ImageSlot image={heroImage} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
    act(() => {
      fireEvent.error(screen.getByRole('img', { name: '宮廟外觀照片' }))
    })
    expect(document.querySelector('picture')).toBeNull()
    rerender(<ImageSlot image={{ ...heroImage, alt: '新照片' }} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
    expect(screen.getByRole('img', { name: '新照片' }).parentElement?.tagName).toBe('PICTURE')
  })

  it('首屏主圖放在 <picture> 裡時，伺服器輸出兩組預先載入：寬版面載橫幅、其餘載整張圖（媒體條件互斥）', () => {
    const html = renderToString(<ImageSlot image={heroImage} alt="宮廟外觀" label="宮廟外觀" sizes={sizes} wide={wide} priority />)
    const links = [...html.matchAll(/<link [^>]*>/g)].map((match) => match[0])
    expect(links).toHaveLength(2)
    const [wideLink, wholeLink] = links
    expect(wideLink).toContain('rel="preload"')
    expect(wideLink).toContain(`imageSrcSet="${wideSrcSet}"`)
    expect(wideLink).toContain('imageSizes="100vw"')
    expect(wideLink).toContain(`media="${wide.media}"`)
    expect(wideLink).toContain('fetchPriority="high"')
    expect(wholeLink).toContain(`imageSrcSet="${wholeSrcSet}"`)
    expect(wholeLink).toContain(`media="not all and ${wide.media}"`)
  })

  describe('AVIF 橫幅與模糊預覽', () => {
    const avif = '/assets/hero-0380-2880.2e86ac9d9a0b.avif'
    const fast: PublicImage = { ...heroImage, wideAvifSrcSet: [{ url: avif, width: 2880 }], placeholder: 'data:image/webp;base64,AAAA' }

    it('AVIF 排在 WebP 前面；寬版面只預先載入 AVIF，不會兩種都下載', () => {
      const html = renderToString(<ImageSlot image={fast} alt="宮廟外觀" label="宮廟外觀" sizes={sizes} wide={wide} priority />)
      const sources = [...html.matchAll(/<source [^>]*>/g)].map((match) => match[0])
      expect(sources).toHaveLength(2)
      expect(sources[0]).toContain('type="image/avif"')
      expect(sources[0]).toContain(`${avif} 2880w`)
      expect(sources[1]).toContain(wideSrcSet)
      expect(sources[1]).not.toContain('type=')
      const links = [...html.matchAll(/<link [^>]*>/g)].map((match) => match[0])
      expect(links).toHaveLength(2)
      expect(links[0]).toContain('type="image/avif"')
      expect(links[0]).toContain(avif)
      expect(links[1]).toContain(`media="not all and ${wide.media}"`)
    })

    it('模糊預覽墊在照片底下，焦點與倍率和照片相同；格式不對的不輸出', () => {
      const { container, rerender } = render(<ImageSlot image={{ ...fast, zoom: 1.5 }} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
      const placeholder = container.querySelector<HTMLElement>('[data-placeholder]')
      expect(placeholder?.nextElementSibling?.tagName).toBe('PICTURE')
      expect(placeholder?.style.backgroundImage).toContain('data:image/webp;base64,AAAA')
      expect(placeholder?.style.backgroundPosition).toBe('50% 38%')
      expect(placeholder?.style.scale).toBe('1.5')
      rerender(<ImageSlot image={{ ...fast, placeholder: 'https://evil.example/x.webp' }} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
      expect(container.querySelector('[data-placeholder]')).toBeNull()
    })

    it('AVIF 載入失敗：改用一般衍生圖', () => {
      render(<ImageSlot image={fast} alt="宮廟外觀" label="宮廟外觀" wide={wide} priority />)
      act(() => {
        fireEvent.error(screen.getByRole('img', { name: '宮廟外觀照片' }))
      })
      expect(document.querySelector('picture, source')).toBeNull()
      expect(screen.getByRole('img', { name: '宮廟外觀照片' }).getAttribute('srcset')).toBe(basicSrcSet)
    })
  })

  it('不是首屏主圖（沒有 priority）時不預先載入', () => {
    const html = renderToString(<ImageSlot image={heroImage} alt="宮廟外觀" label="宮廟外觀" wide={wide} />)
    expect(html).not.toContain('<link')
  })
})
