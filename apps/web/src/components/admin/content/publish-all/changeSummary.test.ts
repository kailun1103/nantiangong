import { describe, expect, it } from 'vitest'
import { ApiError, NetworkError } from '../../../../lib/api/errors'
import { ContentApiError } from '../../../../hooks/admin/content/errors'
import { initialPayload } from '../../../../hooks/admin/content/api'
import { FIELD_LABELS } from '../model/fieldLabels'
import { changeSummaryText, changedFieldNames, pendingItemTitle, publishFailure } from './changeSummary'

/* 「發布變更」畫面的文字：項目名稱、改了哪些欄位、發布失敗的原因 */

describe('pendingItemTitle', () => {
  it('單筆內容用區塊名稱，其他用標題；沒有標題時寫「未命名」', () => {
    expect(pendingItemTitle({ kind: 'temple', title: '南天宮' })).toBe('宮廟沿革')
    expect(pendingItemTitle({ kind: 'services', title: '平安燈' })).toBe('平安燈')
    expect(pendingItemTitle({ kind: 'events', title: '  ' })).toBe('未命名')
  })
})

describe('changedFieldNames', () => {
  it('列出改過的欄位名稱（與表單上的名稱相同）', () => {
    const before = initialPayload('EVENT', { title: '中元法會', date: '2026-08-01', seo: { title: '舊', description: '', ogImage: null } })
    const after = initialPayload('EVENT', { title: '中元普渡法會', date: '2026-08-02', seo: { title: '新', description: '', ogImage: null } })
    expect(changedFieldNames(before, after, FIELD_LABELS.EVENT)).toEqual(['標題', '日期', 'SEO 標題'])
  })

  it('清單裡的多個項目只算一個欄位', () => {
    const before = initialPayload('SERVICE', { name: '平安燈', suitableFor: ['新年'] })
    const after = initialPayload('SERVICE', { name: '平安燈', suitableFor: ['新年祈福', '生日'] })
    expect(changedFieldNames(before, after, FIELD_LABELS.SERVICE)).toEqual(['適用情況'])
  })

  it('只改了排列順序時標示排列順序', () => {
    const before = initialPayload('DEITY', { name: '玄天上帝', sortOrder: 1 })
    const after = initialPayload('DEITY', { name: '玄天上帝', sortOrder: 3 })
    expect(changedFieldNames(before, after, FIELD_LABELS.DEITY)).toEqual(['排列順序'])
  })
})

describe('changeSummaryText', () => {
  it('列出欄位；太多時只列前幾個並寫出總數', () => {
    expect(changeSummaryText(['標題', '日期'])).toBe('改了：標題、日期')
    expect(changeSummaryText(['一', '二', '三'], 2)).toBe('改了：一、二等 3 個欄位')
    expect(changeSummaryText([])).toBe('與公開版本相比沒有看得出來的差異')
  })
})

describe('publishFailure', () => {
  it('版本衝突：說明有人剛改過，請重新整理', () => {
    const failure = publishFailure(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '資料已由其他人修改' }), {})
    expect(failure).toEqual({ message: expect.stringContaining('剛剛有人修改了這一項'), issues: null })
  })

  it('被發布前檢查擋下：列出每個問題與欄位名稱', () => {
    const error = new ContentApiError(new ApiError({ status: 409, code: 'PUBLISH_BLOCKED', message: '發布前檢查未通過' }), {
      issues: [{ path: 'title', category: 'MISSING', message: '請填寫標題' }],
    })
    expect(publishFailure(error, FIELD_LABELS.EVENT)).toEqual({
      message: '發布前檢查沒有通過，請先處理：',
      issues: [{ path: 'title', label: '標題', message: '請填寫標題' }],
    })
  })

  it('其他錯誤：一句說明', () => {
    expect(publishFailure(new NetworkError(new TypeError('failed')), {})).toEqual({ message: '無法連線到伺服器，請確認網路連線後再試一次。', issues: null })
  })
})
