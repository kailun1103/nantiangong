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
