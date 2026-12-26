import { describe, expect, it } from 'vitest'
import { markSize } from './markSize'
import { movedServiceSlug } from './movedServices'

describe('markSize', () => {
  it('一個字用大字級，兩個字用小字級；罕用字算一個字', () => {
    expect(markSize('運', 'big', 'small')).toBe('big')
    expect(markSize('麟鳳', 'big', 'small')).toBe('small')
    expect(markSize('𠮷', 'big', 'small')).toBe('big')
  })
})

describe('movedServiceSlug', () => {
  it('麒麟日、鳳凰日的舊網址都轉到合併頁，其他網址不轉', () => {
    expect(movedServiceSlug('fenghuang-guiren')).toBe('qilin-fenghuang')
    expect(movedServiceSlug('qilin-wenchang')).toBe('qilin-fenghuang')
    expect(movedServiceSlug('buyun-jigai')).toBeUndefined()
    expect(movedServiceSlug('constructor')).toBeUndefined()
  })
})
