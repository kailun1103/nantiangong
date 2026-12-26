import { describe, expect, it } from 'vitest'
import { type PublicMediaInfo, resolveImageRef, toPublicImage } from './content-media'

const MEDIA_ID = '0a1b2c3d-0000-4000-8000-000000000001'
const IMAGE = { mediaId: MEDIA_ID, alt: '廟埕', focalX: 0.5, focalY: 0.4 }

function mediaMap(info: Omit<PublicMediaInfo, 'id'>): Map<string, PublicMediaInfo> {
  return new Map([[MEDIA_ID, { id: MEDIA_ID, ...info }]])
}

describe('toPublicImage', () => {
  it('原圖比 w1600、w2400 小時（衍生圖不放大、寬度相同），srcSet 同一寬度只列一次', () => {
    // 800×1200 直式原圖：長邊 1200，w1600 與 w2400 都維持 800×1200
    const media = mediaMap({
      ready: true,
      width: 800,
      height: 1200,
      variants: [
        { variant: 'w2400', width: 800, height: 1200 },
        { variant: 'w400', width: 267, height: 400 },
        { variant: 'w1600', width: 800, height: 1200 },
        { variant: 'w960', width: 640, height: 960 },
      ],
    })
    const image = toPublicImage(IMAGE, media)
    expect(image?.src).toBe(`/media/${MEDIA_ID}/w1600`)
    expect(image?.srcSet).toEqual([
      { url: `/media/${MEDIA_ID}/w400`, width: 267 },
      { url: `/media/${MEDIA_ID}/w960`, width: 640 },
      { url: `/media/${MEDIA_ID}/w1600`, width: 800 },
    ])
  })

  it('大圖保留四種寬度', () => {
    const media = mediaMap({
      ready: true,
      width: 6000,
      height: 4000,
      variants: [
        { variant: 'w400', width: 400, height: 267 },
        { variant: 'w960', width: 960, height: 640 },
        { variant: 'w1600', width: 1600, height: 1067 },
        { variant: 'w2400', width: 2400, height: 1600 },
      ],
    })
    expect(toPublicImage(IMAGE, media)?.srcSet.map((item) => item.width)).toEqual([400, 960, 1600, 2400])
  })

  it('媒體未完成、已回收或沒有衍生圖時為 null', () => {
    expect(toPublicImage(IMAGE, mediaMap({ ready: false, width: 10, height: 10, variants: [{ variant: 'w400', width: 10, height: 10 }] }))).toBeNull()
    expect(toPublicImage(IMAGE, mediaMap({ ready: true, width: 10, height: 10, variants: [] }))).toBeNull()
    expect(toPublicImage(null, new Map())).toBeNull()
  })

  it('放大倍率：舊資料沒有時為 1，有設定時照用', () => {
    const media = mediaMap({ ready: true, width: 1600, height: 1000, variants: [{ variant: 'w1600', width: 1600, height: 1000 }] })
    expect(toPublicImage(IMAGE, media)?.zoom).toBe(1)
    expect(toPublicImage({ ...IMAGE, zoom: 1.75 }, media)?.zoom).toBe(1.75)
  })
})

describe('toPublicImage 首頁主視覺高解析版', () => {
  // 5046×7572 直式原圖：一般衍生圖最寬 1599；已產生焦點 0.38 的橫幅與 hero-full-2400
  const NORMAL = [
    { variant: 'w400', width: 267, height: 400 },
    { variant: 'w960', width: 640, height: 960 },
    { variant: 'w1600', width: 1066, height: 1600 },
    { variant: 'w2400', width: 1599, height: 2400 },
  ]
  const HERO = [
    { variant: 'hero-0380-3840', width: 3840, height: 2880 },
    { variant: 'hero-0380-1920', width: 1920, height: 1440 },
    { variant: 'hero-0380-5046', width: 5046, height: 3785 },
    { variant: 'hero-0380-2880', width: 2880, height: 2160 },
    { variant: 'hero-full-2400', width: 2400, height: 3601 },
    // 舊焦點的橫幅（尚未清除）不會出現
    { variant: 'hero-0500-1920', width: 1920, height: 1440 },
  ]
  const media = mediaMap({ ready: true, width: 5046, height: 7572, variants: NORMAL, heroVariants: HERO })
  const url = (variant: string): string => `/media/${MEDIA_ID}/${variant}`

  it('srcSet 加入 hero-full-*；焦點相符的橫幅依寬度排序放在 wideSrcSet', () => {
    const image = toPublicImage({ ...IMAGE, focalY: 0.38 }, media, { hero: true })
    expect(image?.src).toBe(url('w1600'))
    expect(image?.srcSet).toEqual([
      { url: url('w400'), width: 267 },
      { url: url('w960'), width: 640 },
      { url: url('w1600'), width: 1066 },
      { url: url('w2400'), width: 1599 },
      { url: url('hero-full-2400'), width: 2400 },
    ])
    expect(image?.wideSrcSet).toEqual([
      { url: url('hero-0380-1920'), width: 1920 },
      { url: url('hero-0380-2880'), width: 2880 },
      { url: url('hero-0380-3840'), width: 3840 },
      { url: url('hero-0380-5046'), width: 5046 },
    ])
  })

  it('焦點以四捨五入後的四位數比對；沒有相符的橫幅時不提供 wideSrcSet（整張圖照樣加入）', () => {
    expect(toPublicImage({ ...IMAGE, focalY: 0.3804 }, media, { hero: true })?.wideSrcSet?.map((item) => item.width)).toEqual([1920, 2880, 3840, 5046])
    const other = toPublicImage({ ...IMAGE, focalY: 0.4 }, media, { hero: true })
    expect(other).not.toHaveProperty('wideSrcSet')
    expect(other?.srcSet.map((item) => item.width)).toEqual([267, 640, 1066, 1599, 2400])
  })

  it('還沒產生高解析版，或不是首頁主視覺時，與一般圖片相同', () => {
    const plain = mediaMap({ ready: true, width: 5046, height: 7572, variants: NORMAL })
    const withoutHero = toPublicImage({ ...IMAGE, focalY: 0.38 }, plain, { hero: true })
    expect(withoutHero).toEqual(toPublicImage({ ...IMAGE, focalY: 0.38 }, plain))
    expect(withoutHero).not.toHaveProperty('wideSrcSet')
    const normal = toPublicImage({ ...IMAGE, focalY: 0.38 }, media)
    expect(normal).not.toHaveProperty('wideSrcSet')
    expect(normal?.srcSet.map((item) => item.width)).toEqual([267, 640, 1066, 1599])
  })

  it('有靜態檔：焦點相符才給 AVIF 橫幅，模糊預覽與焦點無關；非首頁主視覺都不提供', () => {
    const heroStatic = { focalKey: '0380', avif: [{ url: '/assets/hero-0380-2880.avif', width: 2880 }], placeholder: 'data:image/webp;base64,AAAA' }
    for (const heroVariants of [HERO, undefined]) {
      const withStatic = mediaMap({ ready: true, width: 5046, height: 7572, variants: NORMAL, heroVariants, heroStatic })
      expect(toPublicImage({ ...IMAGE, focalY: 0.38 }, withStatic, { hero: true })).toMatchObject({ wideAvifSrcSet: heroStatic.avif, placeholder: heroStatic.placeholder })
      const other = toPublicImage({ ...IMAGE, focalY: 0.4 }, withStatic, { hero: true })
      expect(other).not.toHaveProperty('wideAvifSrcSet')
      expect(other).toHaveProperty('placeholder', heroStatic.placeholder)
      const normal = toPublicImage({ ...IMAGE, focalY: 0.38 }, withStatic)
      expect(normal).not.toHaveProperty('wideAvifSrcSet')
      expect(normal).not.toHaveProperty('placeholder')
    }
  })

  it('一般衍生圖與 hero-full 寬度相同時只列一次（保留一般衍生圖）', () => {
    const landscape = mediaMap({
      ready: true,
      width: 2400,
      height: 1600,
      variants: [{ variant: 'w2400', width: 2400, height: 1600 }],
      heroVariants: [{ variant: 'hero-full-2400', width: 2400, height: 1600 }, { variant: 'hero-full-1920', width: 1920, height: 1280 }],
    })
    expect(toPublicImage(IMAGE, landscape, { hero: true })?.srcSet).toEqual([
      { url: url('hero-full-1920'), width: 1920 },
      { url: url('w2400'), width: 2400 },
    ])
  })
})

describe('resolveImageRef', () => {
  const locked = { id: MEDIA_ID, status: 'READY' as const, trashed: false, defaultAlt: '媒體庫預設' }

  it('替代文字空白時帶入預設值，焦點與放大倍率不變', () => {
    expect(resolveImageRef({ ...IMAGE, alt: ' ', zoom: 2 }, locked)).toEqual({ ...IMAGE, alt: '媒體庫預設', zoom: 2 })
  })

  it('已填替代文字時原樣保留', () => {
    const image = { ...IMAGE, zoom: 1.5 }
    expect(resolveImageRef(image, locked)).toBe(image)
  })
})
