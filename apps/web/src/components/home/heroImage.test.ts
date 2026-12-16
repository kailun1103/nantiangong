import { describe, expect, it } from 'vitest'
import type { PublicImage } from '../../lib/public-content/image'
import { HERO_WIDE_MEDIA, heroSizes, heroWideSource } from './heroImage'

/* 首頁主視覺的挑圖規則：整張圖的 sizes 依螢幕寬高比與照片寬高比計算；寬螢幕的橫幅條件固定 */

function image(width: number, height: number, zoom = 1): PublicImage {
  return { mediaId: 'm', alt: '', focalX: 0.5, focalY: 0.38, zoom, width, height, src: '/media/m/w1600', srcSet: [] }
}

describe('heroSizes', () => {
  it('直式照片（5046×7572）：矮螢幕框高 34rem、比照片瘦的螢幕依高度、其餘 100vw', () => {
    expect(heroSizes(image(5046, 7572))).toBe(
      '(max-height: 38rem) and (max-width: 22.66rem) 22.66rem, ' +
        '(min-height: 38rem) and (max-aspect-ratio: 666/1000) calc(66.64vh - 2.67rem), ' +
        '100vw',
    )
  })

  it('橫式照片（3:2）：直拿的平板依高度取到 150vh，不再只取 100vw', () => {
    expect(heroSizes(image(3000, 2000))).toBe(
      '(max-height: 38rem) and (max-width: 51rem) 51rem, (min-height: 38rem) and (max-aspect-ratio: 1500/1000) calc(150vh - 6rem), 100vw',
    )
  })

  it('放大倍率會放大像素，sizes 一起乘上倍率（夾在 1–3）', () => {
    expect(heroSizes(image(3000, 2000, 2))).toBe(
      '(max-height: 38rem) and (max-width: 51rem) 102rem, (min-height: 38rem) and (max-aspect-ratio: 1500/1000) calc(300vh - 12rem), 200vw',
    )
    expect(heroSizes(image(3000, 2000, 9))).toContain(', 300vw')
  })

  it('沒有尺寸資訊時以 1:1 計算', () => {
    expect(heroSizes(image(0, 0))).toBe('(max-height: 38rem) and (max-width: 34rem) 34rem, (min-height: 38rem) and (max-aspect-ratio: 1000/1000) calc(100vh - 4rem), 100vw')
    expect(heroSizes(null)).toContain(', 100vw')
  })
})

describe('heroWideSource', () => {
  it('螢幕寬高比 ≥ 4:3 且寬度 ≥ 47rem（34rem 高的框也 ≥ 4:3）才用橫幅；橫幅由寬度撐滿，100vw', () => {
    expect(HERO_WIDE_MEDIA).toBe('(min-aspect-ratio: 4/3) and (min-width: 47rem)')
    expect(heroWideSource(image(5046, 7572))).toEqual({ media: HERO_WIDE_MEDIA, sizes: '100vw' })
  })

  it('放大時 sizes 乘上倍率', () => {
    expect(heroWideSource(image(5046, 7572, 1.5)).sizes).toBe('150vw')
  })
})
