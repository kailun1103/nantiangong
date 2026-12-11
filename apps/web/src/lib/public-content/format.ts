/* 由清單衍生的顯示文字（例如「六項服務」），避免數量寫死在畫面上 */

const DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/** 0–99 的中文數字；其他數字用阿拉伯數字 */
export function toChineseNumber(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 99) return String(value)
  if (value < 10) return DIGITS[value]
  const tens = Math.floor(value / 10)
  const ones = value % 10
  return `${tens === 1 ? '' : DIGITS[tens]}十${ones === 0 ? '' : DIGITS[ones]}`
}

/** 奉祀尊數，例如「五尊」；沒有資料（或 0）回傳 null（關於頁與神明照片視窗共用） */
export function statueText(count: number | null): string | null {
  return count ? `${toChineseNumber(count)}尊` : null
}

/** 名稱清單以頓號連接，例如「補運祭改、命盤論事」 */
export function joinNames(names: string[]): string {
  return names.filter(Boolean).join('、')
}

interface TempleFacts {
  templeName: string
  mainDeityName: string | null
  statueCount: number | null
  ancestralTemple: string | null
  lineage: string | null
}

/** 宮廟一句話介紹（關於頁說明、meta description），只使用已發布的事實；沒有的部分略過 */
export function describeTemple({ templeName, mainDeityName, statueCount, ancestralTemple, lineage }: TempleFacts): string {
  const parts: string[] = []
  if (mainDeityName) parts.push(`${templeName}主祀${mainDeityName}${statueCount ? `，奉祀${toChineseNumber(statueCount)}尊` : ''}`)
  else parts.push(templeName)
  if (ancestralTemple) parts.push(`祖廟為${ancestralTemple}`)
  if (lineage) parts.push(`屬${lineage}`)
  return `${parts.join('，')}。`
}
