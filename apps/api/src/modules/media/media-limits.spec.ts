import { describe, expect, it } from 'vitest'
import { CONTENT_LIMITS } from '../content/content-limits'
import { RICH_TEXT_LIMITS } from '../content/validation/rich-text'
import { formatByteLimit, MEDIA_ALT_MAX } from './media.constants'

// 選圖時會把媒體的預設替代文字帶入內容；三處上限必須一致，否則帶入後內容無法存檔
describe('替代文字上限', () => {
  it('媒體預設替代文字、內容圖片替代文字、長文 mediaImage 替代文字上限相同（200 字）', () => {
    expect(MEDIA_ALT_MAX).toBe(200)
    expect(CONTENT_LIMITS.imageAlt).toBe(MEDIA_ALT_MAX)
    expect(RICH_TEXT_LIMITS.maxAltLength).toBe(MEDIA_ALT_MAX)
  })
})

// 上傳超過上限時的訊息會寫出上限
describe('formatByteLimit', () => {
  it('整數 MiB／KiB 直接顯示，非整數無條件捨去到小數一位', () => {
    expect(formatByteLimit(75 * 1024 * 1024)).toBe('75 MiB')
    expect(formatByteLimit(1.75 * 1024 * 1024)).toBe('1.7 MiB')
    expect(formatByteLimit(20_000)).toBe('19.5 KiB')
    expect(formatByteLimit(2048)).toBe('2 KiB')
    expect(formatByteLimit(500)).toBe('500 bytes')
  })
})
