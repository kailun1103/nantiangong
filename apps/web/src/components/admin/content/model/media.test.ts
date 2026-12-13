import { describe, expect, it } from 'vitest'
import { CONTENT_LIMITS } from './limits'
import { cropFrames } from '../../media/mediaFormat'
import { USAGE_PREVIEWS, clampMediaAlt } from './media'

/* 選圖帶入的預設替代文字：超過內容上限（200 字）時截斷，避免草稿存檔失敗 */

const ref = { mediaId: 'm1', alt: '', focalX: 0.5, focalY: 0.5, zoom: 1 }

describe('clampMediaAlt', () => {
  it('未超過上限時回傳原物件', () => {
    const input = { ...ref, alt: '甲'.repeat(CONTENT_LIMITS.imageAlt) }
    expect(clampMediaAlt(input)).toBe(input)
  })

  it('超過上限時截斷到上限並保留其他欄位', () => {
    const result = clampMediaAlt({ ...ref, alt: '舊'.repeat(250), focalX: 0.3 })
    expect([...result.alt]).toHaveLength(CONTENT_LIMITS.imageAlt)
    expect(result).toMatchObject({ mediaId: 'm1', focalX: 0.3, focalY: 0.5 })
  })

  it('以字元計算，不切斷 Unicode 補充平面字元', () => {
    const result = clampMediaAlt({ ...ref, alt: '𠀋'.repeat(3) }, 2)
    expect(result.alt).toBe('𠀋𠀋')
  })

  it('字數算法與後端 MaxLength 相同：❤️ 算 1 字，後端接受的替代文字不截斷', () => {
    // 媒體庫的替代文字上限也是 200 字（同一算法），後端存得進去的預設替代文字，帶入內容時不該被截斷
    const input = { ...ref, alt: '❤️'.repeat(CONTENT_LIMITS.imageAlt) }
    expect(clampMediaAlt(input)).toBe(input)
    // 超過時截到 200 字，不會把 ❤️ 切成 ❤
    expect(clampMediaAlt({ ...ref, alt: '❤️'.repeat(250) }).alt).toBe('❤️'.repeat(CONTENT_LIMITS.imageAlt))
  })
})

describe('USAGE_PREVIEWS', () => {
  it.each(Object.entries(USAGE_PREVIEWS))('%s 的比例都能被裁切預覽接受', (_name, previews) => {
    const frames = cropFrames(undefined, previews)
    expect(frames.map((frame) => frame.css)).toEqual(previews.map((preview) => preview.ratio))
  })
})
