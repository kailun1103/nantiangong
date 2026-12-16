import { describe, expect, it } from 'vitest'
import { ApiError, NetworkError } from '../../../../lib/api/errors'
import { ContentApiError } from '../../../../hooks/admin/content/errors'
import {
  CONTENT_IN_USE_HINT,
  WorkflowBlockedError,
  fieldError,
  isContentInUse,
  issuesFromError,
  issuesFromFieldErrors,
  itemErrors,
  labelForPath,
  toFormErrors,
  workflowErrorMessage,
} from './issues'

/*
 * 發布、下架等被擋下時的問題清單與錯誤訊息：
 * - 欄位路徑轉成看得懂的欄位名稱；
 * - 仍被引用（首頁精選、宮廟主祀）時列出引用來源；
 * - 沒有權限的帳號按到管理員限定的操作（403）時，提示改用管理員帳號。
 */

const labels = {
  title: '活動名稱',
  intro: '活動介紹',
  'schedule.*.time': '行程・時間',
  'hero.images': '首頁大圖',
}

function contentError(code: string, status: number, error: Record<string, unknown>): ContentApiError {
  const body = { error: { code, message: `伺服器訊息：${code}`, ...error } }
  return new ContentApiError(new ApiError({ status, code, message: `伺服器訊息：${code}` }), body.error)
}

describe('labelForPath', () => {
  it('完全相符、陣列索引改成 *、逐層往上找', () => {
    expect(labelForPath('title', labels)).toBe('活動名稱')
    expect(labelForPath('schedule.2.time', labels)).toBe('行程・時間')
    expect(labelForPath('intro.content.2', labels)).toBe('活動介紹')
    expect(labelForPath('hero.images.0.alt', labels)).toBe('首頁大圖')
  })

  it('空路徑代表整筆內容；找不到時顯示原路徑', () => {
    expect(labelForPath('', labels)).toBe('整筆內容')
    expect(labelForPath('unknown.field', labels)).toBe('unknown.field')
  })
})

describe('toFormErrors／fieldError／itemErrors', () => {
  it('伺服器欄位錯誤去掉 payload. 前綴，同一欄位只取第一則', () => {
    expect(toFormErrors({ 'payload.title': '請填寫名稱', title: '第二則', slug: '代稱重複' })).toEqual({ title: '請填寫名稱', slug: '代稱重複' })
  })

  it('fieldError 取欄位本身或其子路徑的第一則訊息', () => {
    const errors = { 'seo.description': '描述太長', title: '請填寫名稱' }
    expect(fieldError(errors, 'title')).toBe('請填寫名稱')
    expect(fieldError(errors, 'seo')).toBe('描述太長')
    expect(fieldError(errors, 'intro')).toBeUndefined()
  })

  it('itemErrors 把清單欄位的錯誤依項目索引分開', () => {
    expect(itemErrors({ 'suitableFor.2': '請填寫內容', 'suitableFor.0.text': '太長', 'suitableFor.2.x': '第二則', other: 'x' }, 'suitableFor')).toEqual({
      0: '太長',
      2: '請填寫內容',
    })
  })
})

describe('issuesFromFieldErrors', () => {
  it('fieldErrors 轉成顯示用的問題清單', () => {
    expect(issuesFromFieldErrors({ 'payload.title': '請填寫名稱' }, labels)).toEqual([{ path: 'title', label: '活動名稱', message: '請填寫名稱' }])
  })
})

describe('issuesFromError（發布、下架被擋下時）', () => {
  it('仍被引用：先說明處理方式，再列出每個引用來源', () => {
    const error = contentError('CONTENT_IN_USE', 409, {
      references: [{ entryId: 'home', kind: 'HOME', title: '首頁', fieldPath: 'featuredServiceIds.1', label: '首頁精選服務' }],
    })
    expect(issuesFromError(error, labels)).toEqual([
      { path: '', label: '仍被引用', message: CONTENT_IN_USE_HINT },
      { path: 'featuredServiceIds.1', label: '首頁精選服務', message: '首頁' },
    ])
  })

  it('一般 ApiError 的 CONTENT_IN_USE 沒有引用細項時只顯示說明', () => {
    expect(issuesFromError(new ApiError({ status: 409, code: 'CONTENT_IN_USE', message: '' }), labels)).toEqual([
      { path: '', label: '仍被引用', message: CONTENT_IN_USE_HINT },
    ])
  })

  it('發布前檢查未通過：列出每一項問題與欄位名稱', () => {
    const error = contentError('PUBLISH_BLOCKED', 422, {
      issues: [
        { path: 'title', category: 'REQUIRED', message: '請填寫名稱' },
        { path: 'schedule.0.time', category: 'FORMAT', message: '時間格式不正確' },
      ],
    })
    expect(issuesFromError(error, labels)).toEqual([
      { path: 'title', label: '活動名稱', message: '請填寫名稱' },
      { path: 'schedule.0.time', label: '行程・時間', message: '時間格式不正確' },
    ])
  })

  it('驗證錯誤改用 fieldErrors；沒有任何細項時顯示伺服器訊息', () => {
    const withFields = new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: '資料有誤', fieldErrors: { 'payload.title': '請填寫名稱' } })
    expect(issuesFromError(withFields, labels)).toEqual([{ path: 'title', label: '活動名稱', message: '請填寫名稱' }])
    const bare = new ApiError({ status: 409, code: 'MEDIA_NOT_READY', message: '圖片仍在處理中' })
    expect(issuesFromError(bare, labels)).toEqual([{ path: '', label: '整筆內容', message: '圖片仍在處理中' }])
  })

  it('不是「被擋下」類的錯誤回 null（由一般錯誤訊息處理）', () => {
    expect(issuesFromError(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '' }), labels)).toBeNull()
    expect(issuesFromError(new NetworkError(new TypeError('x')), labels)).toBeNull()
  })
})

describe('workflowErrorMessage', () => {
  const forbidden = new ApiError({ status: 403, code: 'FORBIDDEN', message: '沒有權限' })

  it('管理員限定的操作被拒時，提示改用管理員帳號，不再提到送審或主管', () => {
    expect(workflowErrorMessage(forbidden, true)).toBe('這項操作限管理員執行，您的帳號沒有權限，請改用管理員帳號。')
    expect(workflowErrorMessage(forbidden, true)).not.toMatch(/送審|主管/)
    expect(workflowErrorMessage(forbidden, false)).toBe('沒有權限執行這個操作。')
  })

  it('前端擋下的操作顯示原因；仍被引用顯示處理方式；其他錯誤沿用一般訊息', () => {
    expect(workflowErrorMessage(new WorkflowBlockedError('草稿尚未儲存成功，請先重試儲存'), true)).toBe('草稿尚未儲存成功，請先重試儲存')
    expect(workflowErrorMessage(new ApiError({ status: 409, code: 'CONTENT_IN_USE', message: '' }), true)).toBe(CONTENT_IN_USE_HINT)
    expect(workflowErrorMessage(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '已被更新' }), false)).toBe('已被更新')
  })

  it('isContentInUse 只認 CONTENT_IN_USE', () => {
    expect(isContentInUse(new ApiError({ status: 409, code: 'CONTENT_IN_USE', message: '' }))).toBe(true)
    expect(isContentInUse(new ApiError({ status: 409, code: 'INVALID_TRANSITION', message: '' }))).toBe(false)
  })
})
