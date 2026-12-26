/*
 * 節日日期的文字輸入：一次貼上整年的日期（2/25、3/25…），轉成 YYYY-MM-DD。
 * 每行一個日期；也接受頓號、逗號或空白分隔、「2月25日」、全形數字與括號裡的星期。
 */

export interface ParsedDates {
  /** YYYY-MM-DD，由早到晚，不重複 */
  dates: string[]
  /** 看不懂或不存在的日期（原文） */
  problems: string[]
}

const DATE_TOKEN = /^(?:(\d{4})[/.-])?(\d{1,2})[/.-](\d{1,2})$/

function toIso(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.toISOString().slice(0, 10)
}

/** year：沒寫年份的日期使用的西元年 */
export function parseDateLines(text: string, year: number): ParsedDates {
  const tokens = text
    // 全形數字、斜線與括號換成半形
    .normalize('NFKC')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(\d{4})\s*年\s*/g, '$1/')
    .replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g, '$1/$2')
    .split(/[\s,、;]+/)
    .filter(Boolean)
  const dates = new Set<string>()
  const problems: string[] = []
  for (const token of tokens) {
    const match = DATE_TOKEN.exec(token)
    const iso = match ? toIso(match[1] ? Number(match[1]) : year, Number(match[2]), Number(match[3])) : null
    if (iso) dates.add(iso)
    else problems.push(token)
  }
  return { dates: [...dates].sort(), problems }
}

/** 每行一個日期；與 year 同年的只寫月日 */
export function formatDateLines(dates: readonly string[], year: number): string {
  return [...dates]
    .sort()
    .map((iso) => {
      const [y, m, d] = iso.split('-').map(Number)
      return y === year ? `${m}/${d}` : `${y}/${m}/${d}`
    })
    .join('\n')
}

/** 日期表的主要年份：第一個日期的年份；還沒有日期時為 fallback */
export function yearOfDates(dates: readonly string[], fallback: number): number {
  const first = [...dates].sort()[0]
  return first ? Number(first.slice(0, 4)) : fallback
}
