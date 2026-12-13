/*
 * 字數計算：與 API 的字數上限相同。API 的 MaxLength／MinLength（class-validator）內部用 validator 的 isLength：
 * - 以字元（code point）計，罕用字（如「𡘙」）、emoji 等 UTF-16 代理對算 1 字；
 * - 接在字後的異體字選擇符（U+FE0E／U+FE0F，例如「❤️」的第二個碼位）不另計。
 * 不用 String#length（代理對會算 2 字，比後端嚴格），也不用 [...value].length（異體字選擇符會多算 1 字）。
 * 注意：後端少數欄位另有算法（網址長度、長文字數等），那些欄位不要用這個函式，見各欄位的說明。
 */

const SURROGATE_PAIR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g
const PRESENTATION_SEQUENCE = /[^︎️][︎️]/g

function isVariationSelector(char: string): boolean {
  return char === '︎' || char === '️'
}

/** 字數（算法與 validator 的 isLength 相同） */
export function textLength(value: string): number {
  const pairs = value.match(SURROGATE_PAIR)?.length ?? 0
  const selectors = value.match(PRESENTATION_SEQUENCE)?.length ?? 0
  return value.length - pairs - selectors
}

/**
 * 截到 max 字以內（字數算法同 textLength）：不切開代理對；
 * 接在最後一個字後面的異體字選擇符不佔字數，一併保留（「❤️」不會被切成「❤」）。
 */
export function truncateText(value: string, max: number): string {
  let count = 0
  let end = 0
  let previous = ''
  for (const char of value) {
    // 與 isLength 相同：前面有字、而且前一個不是選擇符時，這個選擇符不計
    const free = isVariationSelector(char) && previous !== '' && !isVariationSelector(previous)
    if (!free) {
      if (count === max) break
      count += 1
    }
    end += char.length
    previous = char
  }
  return value.slice(0, end)
}
