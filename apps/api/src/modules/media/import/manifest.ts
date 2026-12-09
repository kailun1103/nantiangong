// media:import 的 manifest（CSV）解析。
// 必要欄位：filename、relative_path、bytes、sha256；relative_path 以專案根目錄為基準。
// 支援 UTF-8 BOM、CRLF、雙引號欄位（含逗號與 "" 跳脫）。

export interface ManifestRow {
  // 檔案中的行號（含標題列，從 1 起算），回報錯誤時使用
  line: number
  filename: string
  relativePath: string
  bytes: number
  sha256: string
}

export interface ManifestIssue {
  line: number
  filename: string
  reason: string
}

export interface ParsedManifest {
  rows: ManifestRow[]
  issues: ManifestIssue[]
}

const REQUIRED_COLUMNS = ['filename', 'relative_path', 'bytes', 'sha256'] as const

// 依 RFC 4180 拆解 CSV；回傳每筆記錄與其起始行號
export function parseCsv(text: string): Array<{ line: number; fields: string[] }> {
  const source = text.startsWith('﻿') ? text.slice(1) : text
  const records: Array<{ line: number; fields: string[] }> = []
  let fields: string[] = []
  let field = ''
  let inQuotes = false
  let line = 1
  let recordLine = 1
  let fieldStarted = false

  const endField = (): void => {
    fields.push(field)
    field = ''
    fieldStarted = false
  }
  const endRecord = (): void => {
    endField()
    // 略過完全空白的行
    if (!(fields.length === 1 && fields[0] === '')) records.push({ line: recordLine, fields })
    fields = []
  }

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          inQuotes = false
        }
      } else {
        if (char === '\n') line += 1
        field += char
      }
      continue
    }
    if (char === '"' && !fieldStarted) {
      inQuotes = true
      fieldStarted = true
    } else if (char === ',') {
      endField()
    } else if (char === '\r') {
      // CRLF：由 \n 結束記錄
    } else if (char === '\n') {
      endRecord()
      line += 1
      recordLine = line
    } else {
      field += char
      fieldStarted = true
    }
  }
  if (inQuotes) throw new Error(`CSV 第 ${recordLine} 行的引號沒有結束`)
  if (field !== '' || fields.length > 0) endRecord()
  return records
}

export function parseManifest(text: string): ParsedManifest {
  const records = parseCsv(text)
  const header = records.shift()
  if (header === undefined) throw new Error('manifest 是空的')
  const columns = header.fields.map((name) => name.trim().toLowerCase())
  const missing = REQUIRED_COLUMNS.filter((name) => !columns.includes(name))
  if (missing.length > 0) throw new Error(`manifest 缺少欄位：${missing.join('、')}`)
  const indexOf = (name: (typeof REQUIRED_COLUMNS)[number]): number => columns.indexOf(name)

  const rows: ManifestRow[] = []
  const issues: ManifestIssue[] = []
  for (const record of records) {
    const get = (name: (typeof REQUIRED_COLUMNS)[number]): string => (record.fields[indexOf(name)] ?? '').trim()
    const filename = get('filename')
    const relativePath = get('relative_path')
    const bytesText = get('bytes')
    const sha256 = get('sha256').toLowerCase()
    const label = filename || relativePath || '（未命名）'
    if (relativePath === '') {
      issues.push({ line: record.line, filename: label, reason: '缺少 relative_path' })
      continue
    }
    if (!/^\d+$/.test(bytesText) || !Number.isSafeInteger(Number(bytesText))) {
      issues.push({ line: record.line, filename: label, reason: `bytes 不是正整數（${bytesText}）` })
      continue
    }
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      issues.push({ line: record.line, filename: label, reason: 'sha256 不是 64 字元 hex' })
      continue
    }
    rows.push({ line: record.line, filename: label, relativePath, bytes: Number(bytesText), sha256 })
  }
  return { rows, issues }
}
