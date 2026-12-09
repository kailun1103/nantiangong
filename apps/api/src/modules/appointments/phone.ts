// 電話正規化（前後端同規則）：
// 1. 去除空白、括號、連字號、點
// 2. 開頭 +886 或 886 換成 0
// 3. 只留數字
// 4. 有效格式：手機 09 開頭共 10 碼，或市話 0[2-8] 開頭共 9–10 碼
const SEPARATORS = /[\s()（）\-.]/g
const MOBILE_PATTERN = /^09\d{8}$/
const LANDLINE_PATTERN = /^0[2-8]\d{7,8}$/

// 步驟 1–3：只做轉換、不驗證長度（後台搜尋也用這個做部分比對）
export function normalizePhoneDigits(input: string): string {
  let value = input.replace(SEPARATORS, '')
  if (value.startsWith('+886')) value = `0${value.slice(4)}`
  else if (value.startsWith('886')) value = `0${value.slice(3)}`
  return value.replace(/\D/g, '')
}

// 回傳正規化結果；格式無效時回 undefined
export function normalizePhone(input: string): string | undefined {
  const value = normalizePhoneDigits(input)
  return MOBILE_PATTERN.test(value) || LANDLINE_PATTERN.test(value) ? value : undefined
}
