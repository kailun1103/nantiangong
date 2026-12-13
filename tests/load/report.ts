import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { LatencySummary } from './http.ts'
import type { ScenarioId } from './options.ts'

/*
 * 結果格式：終端機中文表格、JSON 與 Markdown。
 */

export interface ResultRow {
  readonly scenario: ScenarioId
  readonly label: string
  readonly connections: number
  /** 收到回應的請求數 */
  readonly requests: number
  readonly durationSeconds: number
  /** 每秒處理的請求數 */
  readonly rps: number
  /** 毫秒 */
  readonly latency: LatencySummary
  /** 連線錯誤（含逾時）：沒有收到回應 */
  readonly errors: number
  readonly timeouts: number
  /** 收到回應但不是 2xx */
  readonly non2xx: number
  readonly statusCodes: Readonly<Record<string, number>>
}

export interface CheckResult {
  readonly scenario: ScenarioId | '環境'
  readonly name: string
  readonly passed: boolean
  readonly detail: string
}

export interface LoadReport {
  readonly startedAt: string
  readonly finishedAt: string
  readonly elapsedSeconds: number
  readonly environment: Readonly<Record<string, unknown>>
  readonly options: Readonly<Record<string, unknown>>
  readonly rows: readonly ResultRow[]
  readonly checks: readonly CheckResult[]
  /** 各情境的細節（預約結果分類、各時段名額與成功數、限流結果等） */
  readonly details: Readonly<Record<string, unknown>>
  /** 中途失敗時的錯誤訊息 */
  readonly failure?: string
}

// ── 表格 ────────────────────────────────────────────────

const HEADERS = ['情境', '同時連線', '請求數', '每秒請求', '中位數ms', 'p97.5 ms', 'p99 ms', '最大ms', '錯誤', '非2xx'] as const

function errorRatio(row: ResultRow): number {
  const attempted = row.requests + row.errors
  return attempted === 0 ? 0 : row.errors / attempted
}

function non2xxRatio(row: ResultRow): number {
  return row.requests === 0 ? 0 : row.non2xx / row.requests
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

function formatNumber(value: number, digits = 1): string {
  return value.toFixed(digits)
}

function rowCells(row: ResultRow): string[] {
  return [
    `${row.scenario} ${row.label}`,
    String(row.connections),
    String(row.requests),
    formatNumber(row.rps),
    formatNumber(row.latency.p50),
    formatNumber(row.latency.p97_5),
    formatNumber(row.latency.p99),
    formatNumber(row.latency.max),
    percent(errorRatio(row)),
    percent(non2xxRatio(row)),
  ]
}

/** 終端機顯示寬度：中日韓與全形字元占兩格 */
function displayWidth(text: string): number {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6)
    width += wide ? 2 : 1
  }
  return width
}

function pad(text: string, width: number, alignRight: boolean): string {
  const fill = ' '.repeat(Math.max(0, width - displayWidth(text)))
  return alignRight ? fill + text : text + fill
}

export function formatTerminalTable(rows: readonly ResultRow[]): string {
  const table = [[...HEADERS], ...rows.map(rowCells)]
  const widths = HEADERS.map((_, column) => Math.max(...table.map((cells) => displayWidth(cells[column] ?? ''))))
  const line = (cells: readonly string[]): string =>
    cells.map((cell, column) => pad(cell, widths[column] ?? 0, column > 0)).join('  ')
  const separator = widths.map((width) => '─'.repeat(width)).join('  ')
  return [line(table[0] ?? []), separator, ...table.slice(1).map(line)].join('\n')
}

export function formatChecks(checks: readonly CheckResult[]): string {
  return checks.map((check) => `${check.passed ? '通過' : '失敗'}  [${check.scenario}] ${check.name}：${check.detail}`).join('\n')
}

// ── 檔案 ────────────────────────────────────────────────

const NOTES = [
  '「錯誤」是沒有收到回應的比例（連線失敗或逾時）；「非2xx」是收到回應但狀態碼不是 2xx 的比例。',
  'C 與 P 的非 2xx 是預期結果：C 名額用完後回 409 SLOT_FULL，P 超過上限後回 429 RATE_LIMITED。',
  'C 與 P 是一次同時送出固定數量，每秒請求數＝筆數÷全部完成所花的時間。',
  'A、B 是「同時連線數」個使用者各自連續送請求（收到完整回應才送下一個），每秒請求數＝完成筆數÷實際秒數。',
  '回應時間都由腳本逐筆量測（從送出到讀完整個回應），同一台電腦上執行，包含用戶端本身的負擔。',
]

export function writeReportFiles(report: LoadReport, resultsDir: string, stamp: string): { json: string; markdown: string } {
  mkdirSync(resultsDir, { recursive: true })
  const json = path.join(resultsDir, `load-${stamp}.json`)
  const markdown = path.join(resultsDir, `load-${stamp}.md`)
  writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  writeFileSync(markdown, formatMarkdown(report), 'utf8')
  return { json, markdown }
}

function escapeCell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ')
}

function formatMarkdown(report: LoadReport): string {
  const lines: string[] = []
  const passed = report.checks.filter((check) => check.passed).length
  lines.push('# 南天宮網站壓力測試結果', '')
  lines.push(`- 開始：${taipeiTime(report.startedAt)}（台北時間）`)
  lines.push(`- 結束：${taipeiTime(report.finishedAt)}（共 ${report.elapsedSeconds.toFixed(0)} 秒）`)
  lines.push(`- 檢查：${passed}／${report.checks.length} 通過`)
  if (report.failure !== undefined) lines.push(`- **中途失敗**：${escapeCell(report.failure)}`)
  lines.push('')

  lines.push('## 環境', '')
  for (const [key, value] of Object.entries(report.environment)) lines.push(`- ${key}：${formatValue(value)}`)
  lines.push('', '## 參數', '')
  for (const [key, value] of Object.entries(report.options)) lines.push(`- ${key}：${formatValue(value)}`)

  lines.push('', '## 結果', '')
  lines.push(`| ${HEADERS.join(' | ')} | 狀態碼 |`)
  lines.push(`| ${HEADERS.map((_, index) => (index === 0 ? '---' : '---:')).join(' | ')} | --- |`)
  for (const row of report.rows) {
    const codes = Object.entries(row.statusCodes)
      .map(([code, count]) => `${code}×${count}`)
      .join('、')
    lines.push(`| ${rowCells(row).map(escapeCell).join(' | ')} | ${escapeCell(codes)} |`)
  }
  lines.push('')
  for (const note of NOTES) lines.push(`- ${note}`)

  lines.push('', '## 檢查', '')
  lines.push('| 結果 | 情境 | 項目 | 說明 |', '| --- | --- | --- | --- |')
  for (const check of report.checks) {
    lines.push(`| ${check.passed ? '通過' : '**失敗**'} | ${check.scenario} | ${escapeCell(check.name)} | ${escapeCell(check.detail)} |`)
  }

  if (Object.keys(report.details).length > 0) {
    lines.push('', '## 細節', '', '```json', JSON.stringify(report.details, null, 2), '```')
  }
  lines.push('')
  return lines.join('\n')
}

function taipeiTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })
}

function formatValue(value: unknown): string {
  if (Array.isArray(value)) return value.join('、')
  if (typeof value === 'object' && value !== null) return JSON.stringify(value)
  return String(value)
}
