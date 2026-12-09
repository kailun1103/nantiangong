import type { DraftSaveRequest } from '../../../../hooks/admin/content/draftSaveQueue'
import type { PublishCheck, WithdrawImpact } from '../WorkflowActions'
import type { ContentEntryView } from './entry'
import type { EditorValue } from './payloads'

export interface PublishOutcome<P> {
  entry: ContentEntryView<P>
  /** 草稿與公開版本相同，未建立新版本 */
  unchanged: boolean
  message: string
}

/** 編輯頁對單筆內容的操作（由 hooks/admin/content 建立，成功後已更新查詢快取） */
export interface ContentEntryApi<P> {
  saveDraft: (request: DraftSaveRequest<EditorValue<P>>) => Promise<ContentEntryView<P>>
  /** 重新取得伺服器最新資料（衝突時比對用） */
  fetchLatest: () => Promise<ContentEntryView<P>>
  publishCheck: () => Promise<PublishCheck>
  impact: () => Promise<WithdrawImpact>
  submit: (expectedVersion: number) => Promise<ContentEntryView<P>>
  publish: (expectedVersion: number) => Promise<PublishOutcome<P>>
  unpublish: (expectedVersion: number, reason: string, confirmedActiveAppointments: number | null) => Promise<ContentEntryView<P>>
  archive: (expectedVersion: number, reason: string, confirmedActiveAppointments: number | null) => Promise<ContentEntryView<P>>
  unarchive: (expectedVersion: number) => Promise<ContentEntryView<P>>
}
