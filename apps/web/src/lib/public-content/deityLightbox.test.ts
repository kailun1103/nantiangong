import { describe, expect, it } from 'vitest'
import { lightboxDeities, stepIndex, swipeStep } from './deityLightbox'
import type { PublicImage } from './image'
import type { DeityView } from './types'

/* 神明照片懸浮視窗：可切換清單、循環切換與手機滑動判斷 */

function image(src: string): PublicImage {
  return { mediaId: 'm', alt: '', focalX: 0.5, focalY: 0.5, zoom: 1, width: 1600, height: 2000, src, srcSet: [{ url: src, width: 1600 }] }
}

function deity(slug: string, img: PublicImage | null): DeityView {
  return { slug, name: slug, category: 'COMPANION', description: null, image: img, statueCount: null, ancestralTemple: null }
}

describe('lightboxDeities', () => {
  it('只留有站內照片的神明，順序與原清單相同', () => {
    const list = [
      deity('a', image('/media/a/w1600')),
      deity('no-image', null),
      deity('b', image('/media/b/w1600')),
      deity('external', image('https://example.com/x.jpg')),
      deity('protocol-relative', image('//example.com/x.jpg')),
      deity('backslash', image('/\\example.com/x.jpg')),
      deity('c', image('/media/c/w1600')),
    ]
    expect(lightboxDeities(list).map((d) => d.slug)).toEqual(['a', 'b', 'c'])
  })

  it('沒有可用照片時回傳空清單', () => {
    expect(lightboxDeities([])).toEqual([])
    expect(lightboxDeities([deity('x', null)])).toEqual([])
  })
})

describe('stepIndex', () => {
  it('往前、往後各移一位', () => {
    expect(stepIndex(3, 1, 9)).toBe(4)
    expect(stepIndex(3, -1, 9)).toBe(2)
  })

  it('頭尾相接循環', () => {
    expect(stepIndex(0, -1, 9)).toBe(8)
    expect(stepIndex(8, 1, 9)).toBe(0)
    expect(stepIndex(0, 1, 2)).toBe(1)
    expect(stepIndex(1, 1, 2)).toBe(0)
  })

  it('只有一位或沒有時不動', () => {
    expect(stepIndex(0, 1, 1)).toBe(0)
    expect(stepIndex(0, -1, 1)).toBe(0)
    expect(stepIndex(0, 1, 0)).toBe(0)
    expect(stepIndex(0, -1, 0)).toBe(0)
  })
})

describe('swipeStep', () => {
  it('往左滑看下一位、往右滑看上一位', () => {
    expect(swipeStep(-80, 5)).toBe(1)
    expect(swipeStep(80, -5)).toBe(-1)
  })

  it('剛好 50px 就算；不到門檻不切換', () => {
    expect(swipeStep(-50, 0)).toBe(1)
    expect(swipeStep(50, 0)).toBe(-1)
    expect(swipeStep(-49, 0)).toBe(0)
    expect(swipeStep(49, 0)).toBe(0)
    expect(swipeStep(0, 0)).toBe(0)
  })

  it('上下捲動或斜向（垂直距離不小於水平）不切換', () => {
    expect(swipeStep(10, 200)).toBe(0)
    expect(swipeStep(-60, 60)).toBe(0)
    expect(swipeStep(-60, -90)).toBe(0)
    expect(swipeStep(70, 69)).toBe(-1)
  })

  it('無效數值不切換', () => {
    expect(swipeStep(Number.NaN, 0)).toBe(0)
    expect(swipeStep(Number.NEGATIVE_INFINITY, 0)).toBe(0)
  })
})
