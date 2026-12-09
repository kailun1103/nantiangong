import type { StatusTone } from '../../ui/StatusBadge'

/*
 * 內容狀態的兩個面向：
 * - 公開面：目前官網是否有公開版本（已發布／未發布／已下架／已封存）；
 * - 草稿面：是否有尚未發布的修改、送審狀態。
 * 一筆內容可以「已有公開版本，同時有新草稿」，開始編輯不會讓原公開內容消失。
 */

export type PublicState = 'published' | 'draft' | 'unpublished' | 'archived'
export type ReviewState = 'none' | 'pending' | 'stale'

export interface EntryStatus {
  /** 目前有公開版本 */
  published: boolean
  /** 曾經發布過（slug 因此固定） */
  everPublished: boolean
  archived: boolean
  /** 草稿與公開版本不同（或從未發布） */
  hasUnpublishedChanges: boolean
  review: ReviewState
  reviewRequestedAt?: string | null
  reviewRequestedByName?: string | null
  /** 送審時的草稿 version */
  reviewRequestedVersion?: number | null
  publishedAt?: string | null
  publishedRevisionNo?: number | null
}

export function publicStateOf(status: EntryStatus): PublicState {
  if (status.archived) return 'archived'
  if (status.published) return 'published'
  return status.everPublished ? 'unpublished' : 'draft'
}

export const PUBLIC_STATE_LABELS: Record<PublicState, { label: string; tone: StatusTone; description: string }> = {
  published: { label: '已發布', tone: 'success', description: '官網目前顯示公開版本' },
  draft: { label: '未發布', tone: 'muted', description: '尚未發布過，官網看不到' },
  unpublished: { label: '已下架', tone: 'warning', description: '曾經發布，目前官網不顯示；版本仍保留' },
  archived: { label: '已封存', tone: 'neutral', description: '已封存，官網不顯示；可解除封存回到草稿' },
}

export const REVIEW_STATE_LABELS: Record<Exclude<ReviewState, 'none'>, { label: string; tone: StatusTone; description: string }> = {
  pending: { label: '待審', tone: 'info', description: '已送審，等待主管發布' },
  stale: { label: '需重新送審', tone: 'warning', description: '送審後草稿又被修改，原送審已作廢' },
}

/** 草稿面的標籤：有公開版本時顯示「有未發布修改」，從未發布顯示「草稿」 */
export function draftLabelOf(status: EntryStatus): { label: string; tone: StatusTone } | null {
  if (status.archived) return null
  if (!status.published) return null
  return status.hasUnpublishedChanges ? { label: '有未發布修改', tone: 'warning' } : { label: '與公開版本相同', tone: 'muted' }
}
