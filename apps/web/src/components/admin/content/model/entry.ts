import type { ComponentType } from 'react'
import type { AnyContentKind } from '../../../../pages/admin/content/kinds'
import type { FieldLabels } from './diff'
import type { EditorValue } from './payloads'
import type { EntryStatus } from './status'

/** 服務的預約設定摘要（唯讀；在「服務預約設定」修改） */
export interface EntryBooking {
  serviceId: string
  code: string
  bookingEnabled: boolean
  specialDateOnly: boolean
}

/** 後台編輯頁使用的內容資料（由 API 回應轉換而來） */
export interface ContentEntryView<P> {
  id: string
  kind: AnyContentKind
  slug: string | null
  /** slug 只在從未發布前可修改 */
  slugEditable: boolean
  singleton: boolean
  /** 列表與頁首顯示的名稱（草稿） */
  title: string
  draft: P
  draftVersion: number
  /** 目前公開版本的內容；未發布為 null */
  publishedPayload: P | null
  publishedRevisionId: string | null
  status: EntryStatus
  createdAt: string
  updatedAt: string
  updatedByName: string | null
  booking: EntryBooking | null
}

/** 各種內容表單的共同 props */
export interface KindFormProps<P> {
  value: EditorValue<P>
  onChange: (next: EditorValue<P>) => void
  /** 欄位路徑（payload 內，或 slug）→ 錯誤訊息 */
  errors: Record<string, string>
  entry: ContentEntryView<P>
  readOnly: boolean
}

/** 各種內容的設定：欄位名稱、標題取得方式與表單元件 */
export interface KindDefinition<P> {
  kind: AnyContentKind
  fieldLabels: FieldLabels
  titleOf: (payload: P) => string
  Form: ComponentType<KindFormProps<P>>
}
