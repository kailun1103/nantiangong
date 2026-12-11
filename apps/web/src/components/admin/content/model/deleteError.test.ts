import { describe, expect, it } from 'vitest'
import { ApiError, NetworkError } from '../../../../lib/api/errors'
import { toContentApiError } from '../../../../hooks/admin/content/errors'
import { describeDeleteError } from './deleteError'

/* 列表「刪除」失敗時對話框的訊息 */

function errorResponse(status: number, error: Record<string, unknown>) {
  return toContentApiError(new Response(null, { status }), { error: { fieldErrors: {}, requestId: 'r1', ...error } })
}

describe('describeDeleteError', () => {
  it('版本衝突：請使用者確認後再刪除，並要求重新取得列表', () => {
    const failure = describeDeleteError(errorResponse(409, { code: 'EDIT_CONFLICT', message: '草稿已被其他人更新', current: {} }), '活動')
    expect(failure).toEqual({ message: '這筆活動剛被其他人修改，列表已重新整理，請確認後再刪除。', references: [], refreshList: true })
  })

  it('沒有權限：固定訊息', () => {
    expect(describeDeleteError(errorResponse(403, { code: 'FORBIDDEN', message: 'Forbidden' }), '服務')).toEqual({
      message: '沒有權限執行這個操作。',
      references: [],
      refreshList: false,
    })
  })

  it('仍被引用：後端訊息＋引用來源（連到來源的編輯頁）', () => {
    const failure = describeDeleteError(
      errorResponse(409, {
        code: 'CONTENT_IN_USE',
        message: '此內容仍被其他內容引用，請先更新引用來源再刪除',
        references: [
          { entryId: 'home-id', kind: 'HOME', title: '首頁', fieldPath: 'featuredPriestIds.0', label: '首頁的精選道長' },
          { entryId: 'e-1', kind: 'EVENT', title: '春季法會', fieldPath: 'relatedServiceIds.0', label: '相關服務（法會活動：春季法會）' },
          { entryId: 'x', kind: 'UNKNOWN', title: '', fieldPath: '', label: '格式不符的項目會略過' },
        ],
      }),
      '道長',
    )
    expect(failure).toEqual({
      message: '此內容仍被其他內容引用，請先更新引用來源再刪除',
      references: [
        { label: '首頁的精選道長', href: '/admin/content/home' },
        { label: '相關服務（法會活動：春季法會）', href: '/admin/content/events/e-1' },
      ],
      refreshList: false,
    })
  })

  it('發布過、服務已有預約紀錄（INVALID_TRANSITION）：直接顯示後端訊息', () => {
    const failure = describeDeleteError(errorResponse(409, { code: 'INVALID_TRANSITION', message: '這個服務已有預約紀錄，不能刪除' }), '服務')
    expect(failure).toEqual({ message: '這個服務已有預約紀錄，不能刪除', references: [], refreshList: false })
  })

  it('找不到（可能已被其他人刪除）：顯示訊息並要求重新取得列表', () => {
    const failure = describeDeleteError(new ApiError({ status: 404, code: 'NOT_FOUND', message: '找不到這筆內容' }), '神明')
    expect(failure).toEqual({ message: '找不到這筆內容', references: [], refreshList: true })
  })

  it('網路錯誤：共用訊息', () => {
    expect(describeDeleteError(new NetworkError(new TypeError('fetch failed')), '活動').message).toBe('無法連線到伺服器，請確認網路連線後再試一次。')
  })
})
