import { HEADER_THEME_LABELS } from '../../../../lib/headerTheme'
import { isRichTextDoc, normalizeRichTextDoc, richTextToPlainText } from '../../../../lib/rich-text-editor/normalize'

/*
 * 內容差異：把 payload 攤平成「欄位 → 可讀文字」，逐欄比較；長文與多行文字再做逐行比對。
 * 用於衝突畫面（伺服器最新 vs 本機未存）、發布前比對（草稿 vs 公開版本）與版本頁。
 */

export interface FlatField {
  path: string
  label: string
  text: string
}

export interface FieldDiff {
  path: string
  label: string
  before: string
  after: string
}

/** 欄位名稱：key 為欄位路徑，陣列索引以 * 表示（例如 'suitableFor'、'blocks.*.visible'） */
export type FieldLabels = Record<string, string>

export const EMPTY_TEXT = '（未填）'

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isMediaRefLike(value: JsonRecord): boolean {
  return typeof value.mediaId === 'string' && ('alt' in value || 'focalX' in value)
}

function describeMediaRef(value: JsonRecord): string {
  const alt = typeof value.alt === 'string' && value.alt ? value.alt : '未填替代文字'
  const focal =
    typeof value.focalX === 'number' && typeof value.focalY === 'number'
      ? `，焦點 ${Math.round(value.focalX * 100)}%／${Math.round(value.focalY * 100)}%`
      : ''
  const zoom = typeof value.zoom === 'number' && value.zoom > 1 ? `，放大 ${Math.round(value.zoom * 100) / 100} 倍` : ''
  const id = typeof value.mediaId === 'string' ? value.mediaId.slice(0, 8) : ''
  return `照片 ${id}（${alt}${focal}${zoom}）`
}

function labelFor(path: string, labels: FieldLabels): string {
  const pattern = path.replace(/\.\d+(?=\.|$)/g, '.*')
  if (labels[path]) return labels[path]
  if (labels[pattern]) {
    // 帶入項目序號：「區塊 2・顯示」
    const indexes = [...path.matchAll(/\.(\d+)(?=\.|$)/g)].map((match) => Number(match[1]) + 1)
    return indexes.length ? `${labels[pattern]}（第 ${indexes.join('、')} 項）` : labels[pattern]
  }
  return path
}

// 以代碼保存的值改顯示名稱（例如頂端列配色 INK →「深墨」）；key 為欄位路徑
const VALUE_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'headerTheme.preset': HEADER_THEME_LABELS,
  'offerings.placement': { TOP: '頁面上方', BOTTOM: '頁面下方' },
}

function scalarText(value: unknown): string {
  if (value === null || value === undefined || value === '') return EMPTY_TEXT
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  return JSON.stringify(value)
}

/**
 * 攤平 payload：
 * - 長文（Tiptap doc）轉為純文字；圖片引用顯示 id 前段、替代文字與焦點；
 * - 字串或數字陣列合併成多行清單；物件陣列逐項展開。
 */
export function flattenPayload(payload: unknown, labels: FieldLabels = {}, prefix = ''): FlatField[] {
  const fields: FlatField[] = []
  const push = (path: string, text: string) => fields.push({ path, label: labelFor(path, labels), text })

  if (!isRecord(payload)) {
    if (prefix) push(prefix, scalarText(payload))
    return fields
  }
  for (const [key, value] of Object.entries(payload)) {
    // 種類識別欄位不是使用者編輯的內容；順序由「發布排序」管理，不列入內容比對
    if (!prefix && (key === 'kind' || key === 'sortOrder')) continue
    const path = prefix ? `${prefix}.${key}` : key
    if (isRichTextDoc(value)) {
      push(path, richTextToPlainText(normalizeRichTextDoc(value)) || EMPTY_TEXT)
    } else if (isRecord(value)) {
      if (isMediaRefLike(value)) push(path, describeMediaRef(value))
      else fields.push(...flattenPayload(value, labels, path))
    } else if (Array.isArray(value)) {
      if (value.every((item) => !isRecord(item) && !Array.isArray(item))) {
        push(path, value.length ? value.map((item) => `• ${scalarText(item)}`).join('\n') : EMPTY_TEXT)
      } else {
        value.forEach((item, index) => {
          if (isRecord(item) && isMediaRefLike(item)) push(`${path}.${index}`, describeMediaRef(item))
          else fields.push(...flattenPayload(item, labels, `${path}.${index}`))
        })
        if (!value.length) push(path, EMPTY_TEXT)
      }
    } else {
      push(path, (typeof value === 'string' ? VALUE_LABELS[path]?.[value] : undefined) ?? scalarText(value))
    }
  }
  return fields
}

/** 逐欄比較，只回傳有差異的欄位（依 after 的欄位順序，再補上只存在於 before 的欄位） */
export function diffPayloads(before: unknown, after: unknown, labels: FieldLabels = {}): FieldDiff[] {
  const beforeFields = new Map(flattenPayload(before, labels).map((field) => [field.path, field]))
  const afterFields = flattenPayload(after, labels)
  const diffs: FieldDiff[] = []
  for (const field of afterFields) {
    const previous = beforeFields.get(field.path)
    beforeFields.delete(field.path)
    const beforeText = previous?.text ?? EMPTY_TEXT
    if (beforeText !== field.text) diffs.push({ path: field.path, label: field.label, before: beforeText, after: field.text })
  }
  for (const field of beforeFields.values()) {
    if (field.text !== EMPTY_TEXT) diffs.push({ path: field.path, label: field.label, before: field.text, after: EMPTY_TEXT })
  }
  return diffs
}

export interface LineChange {
  type: 'same' | 'added' | 'removed'
  text: string
}

/** 逐行差異（LCS）；超過 2,000 行時改為整段比較，避免大量運算卡住畫面 */
export function diffLines(before: string, after: string): LineChange[] {
  const a = before.split('\n')
  const b = after.split('\n')
  if (a.length * b.length > 4_000_000) {
    return [...a.map((text) => ({ type: 'removed' as const, text })), ...b.map((text) => ({ type: 'added' as const, text }))]
  }
  // lengths[i][j]：a[i:] 與 b[j:] 的最長共同子序列長度
  const lengths: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i][j] = a[i] === b[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }
  const changes: LineChange[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      changes.push({ type: 'same', text: a[i] })
      i += 1
      j += 1
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      changes.push({ type: 'removed', text: a[i] })
      i += 1
    } else {
      changes.push({ type: 'added', text: b[j] })
      j += 1
    }
  }
  while (i < a.length) changes.push({ type: 'removed', text: a[i++] })
  while (j < b.length) changes.push({ type: 'added', text: b[j++] })
  return changes
}

/** 把整份 payload 轉成可複製的純文字（欄位名稱＋內容） */
export function payloadToClipboardText(payload: unknown, labels: FieldLabels = {}): string {
  return flattenPayload(payload, labels)
    .map((field) => `【${field.label}】\n${field.text}`)
    .join('\n\n')
}
