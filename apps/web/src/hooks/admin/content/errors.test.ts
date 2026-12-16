import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../lib/api/errors'
import { ContentApiError, flattenFieldErrors, isEditConflict, toContentApiError } from './errors'

/*
 * 內容端點的錯誤：除共用欄位外，保留
 * 版本衝突時伺服器最新的資料（current）、仍被引用的來源（references）、
 * 下架服務時的未來有效預約數（futureActiveAppointments）、發布前檢查清單（issues）。
 * 格式不符的附加資料直接略過，不讓畫面拿到殘缺的資料。
 */

const responseOf = (status: number) => new Response(null, { status })

describe('flattenFieldErrors', () => {
  it('巢狀物件攤平成點分隔路徑，每個欄位取第一則', () => {
    expect(flattenFieldErrors({ payload: { title: ['請填寫名稱', '第二則'], schedule: { '0': { time: ['格式不正確'] } } } })).toEqual({
      'payload.title': '請填寫名稱',
      'payload.schedule.0.time': '格式不正確',
    })
  })

  it('[{ field|path, message }] 形式加上前綴；缺少欄位名稱的項目用前綴本身', () => {
    expect(
      flattenFieldErrors({
        payload: [
          { field: 'name', message: '請填寫姓名' },
          { path: 'seo.title', message: '太長' },
          { message: '整個 payload 有誤' },
          { field: 'name', message: '第二則' },
          { field: 'ignored' },
        ],
      }),
    ).toEqual({ 'payload.name': '請填寫姓名', 'payload.seo.title': '太長', payload: '整個 payload 有誤' })
  })

  it('字串值與最上層的字串陣列', () => {
    expect(flattenFieldErrors({ slug: '代稱重複' })).toEqual({ slug: '代稱重複' })
    // 最上層沒有欄位名稱的訊息無處可放，略過
    expect(flattenFieldErrors(['沒有欄位'])).toEqual({})
    expect(flattenFieldErrors(null)).toEqual({})
  })
})

describe('toContentApiError', () => {
  it('保留版本衝突時伺服器最新的資料', () => {
    const current = { id: 'e-1', draftVersion: 8 }
    const error = toContentApiError(responseOf(409), { error: { code: 'EDIT_CONFLICT', message: '已被更新', requestId: 'r-1', current } })
    expect(error).toBeInstanceOf(ContentApiError)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 409, code: 'EDIT_CONFLICT', message: '已被更新', requestId: 'r-1', current })
    expect(isEditConflict(error)).toBe(true)
  })

  it('只保留格式正確的引用來源與檢查項目', () => {
    const error = toContentApiError(responseOf(409), {
      error: {
        code: 'CONTENT_IN_USE',
        message: '仍被引用',
        references: [
          { entryId: 'home', kind: 'HOME', title: '首頁', fieldPath: 'featuredServiceIds.0', label: '首頁精選服務' },
          { entryId: 'x', kind: 'UNKNOWN', title: '未知種類', fieldPath: 'a', label: 'b' },
          { entryId: 'y', kind: 'EVENT', title: 1, fieldPath: 'a', label: 'b' },
          'bad',
        ],
        issues: [{ path: 'title', message: '請填寫名稱' }, { path: 'x' }, { path: 'image', category: 'MEDIA', message: '圖片處理中' }],
        futureActiveAppointments: 3,
      },
    })
    expect(error.references).toEqual([{ entryId: 'home', kind: 'HOME', title: '首頁', fieldPath: 'featuredServiceIds.0', label: '首頁精選服務' }])
    expect(error.issues).toEqual([
      { path: 'title', category: '', message: '請填寫名稱' },
      { path: 'image', category: 'MEDIA', message: '圖片處理中' },
    ])
    expect(error.futureActiveAppointments).toBe(3)
  })

  it('私人預覽站把發布前檢查與預約數放在 error.details 裡，同樣讀得到', () => {
    const error = toContentApiError(responseOf(409), {
      error: {
        code: 'PUBLISH_BLOCKED',
        message: '發布前檢查未通過',
        details: { issues: [{ path: '', category: 'REFERENCE', message: '請確認引用的圖片仍可使用，且相關內容都已發布' }], futureActiveAppointments: 2 },
      },
    })
    expect(error.issues).toEqual([{ path: '', category: 'REFERENCE', message: '請確認引用的圖片仍可使用，且相關內容都已發布' }])
    expect(error.futureActiveAppointments).toBe(2)
  })

  it('巢狀 fieldErrors 攤平後與共用格式合併', () => {
    const error = toContentApiError(responseOf(400), {
      error: { code: 'VALIDATION_ERROR', message: '資料有誤', fieldErrors: { payload: { title: ['請填寫名稱'] } } },
    })
    expect(error.fieldErrors).toEqual({ 'payload.title': '請填寫名稱' })
  })

  it('沒有標準錯誤格式（例如代理的 502）時附加資料為空值', () => {
    const error = toContentApiError(responseOf(502), 'Bad Gateway')
    expect(error).toMatchObject({ status: 502, code: 'HTTP_502', current: null, references: [], issues: [], futureActiveAppointments: null })
  })
})

describe('isEditConflict', () => {
  it('只認 EDIT_CONFLICT', () => {
    expect(isEditConflict(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '' }))).toBe(true)
    expect(isEditConflict(new ApiError({ status: 409, code: 'INVALID_TRANSITION', message: '' }))).toBe(false)
    expect(isEditConflict(new Error('EDIT_CONFLICT'))).toBe(false)
  })
})
