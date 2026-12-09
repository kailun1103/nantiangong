// CSV 產生（RFC 4180）：欄位含逗號、雙引號、換行時以雙引號包住並把引號加倍；
// 以 = + - @ 或 Tab／CR 開頭的文字前面加單引號，避免試算表把它當公式執行（CSV injection）
const FORMULA_PREFIX = /^[=+\-@\t\r]/
const NEEDS_QUOTES = /[",\r\n]/

export const CSV_BOM = '﻿'
const LINE_BREAK = '\r\n'

export type CsvValue = string | number | null | undefined

export function escapeCsvField(value: CsvValue): string {
  if (value === null || value === undefined) return ''
  let text = typeof value === 'number' ? String(value) : value
  if (typeof value === 'string' && FORMULA_PREFIX.test(text)) text = `'${text}`
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function toCsvRow(values: readonly CsvValue[]): string {
  return values.map(escapeCsvField).join(',')
}

// 完整 CSV 文件：UTF-8 BOM（讓 Excel 正確辨識中文）＋ CRLF 換行
export function buildCsv(header: readonly string[], rows: ReadonlyArray<readonly CsvValue[]>): string {
  return `${CSV_BOM}${[toCsvRow(header), ...rows.map(toCsvRow)].join(LINE_BREAK)}${LINE_BREAK}`
}
