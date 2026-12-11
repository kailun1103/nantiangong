import { describe, expect, it } from 'vitest'
import { toPhrases } from './phrases'

describe('toPhrases', () => {
  it('在句讀後分段，句讀留在前一段', () => {
    expect(toPhrases('主祀文衡聖帝。補運祭改、命盤論事等服務，歡迎先透過 LINE 洽詢。')).toEqual([
      '主祀文衡聖帝。',
      '補運祭改、',
      '命盤論事等服務，',
      '歡迎先透過 LINE 洽詢。',
    ])
  })

  it('沒有句讀結尾時，最後一段照樣保留', () => {
    expect(toPhrases('守仁義禮智信，在日常裡安頓身心')).toEqual(['守仁義禮智信，', '在日常裡安頓身心'])
  })

  it('句讀後的右引號、右括號跟著前一段', () => {
    expect(toPhrases('請先預約。」謝謝（含週末。）再見')).toEqual(['請先預約。」', '謝謝（含週末。）', '再見'])
  })

  it('沒有句讀的文字與空字串', () => {
    expect(toPhrases('主祀文衡聖帝')).toEqual(['主祀文衡聖帝'])
    expect(toPhrases('')).toEqual([])
  })
})
