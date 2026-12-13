import { describe, expect, it } from 'vitest'
import { ApiError, NetworkError } from '../../../lib/api/errors'
import { STALE_MESSAGE, bookingErrorMessage, isCapacityError, isStaleError } from './bookingErrors'

/*
 * 預約後台的錯誤判斷：
 * - 資料已被別人改過（版本衝突、狀態已改變）→ 畫面要重新取得資料，不可用舊畫面覆寫別人的處理；
 * - 名額、服務類錯誤 → 用預約情境的說明，並明確告知「原本的預約沒有變更」。
 */

const apiError = (code: string, status = 409, message = `伺服器訊息：${code}`) => new ApiError({ status, code, message })

describe('isStaleError（資料已被其他人更新）', () => {
  it('版本衝突與狀態已改變都要重新取得資料', () => {
    expect(isStaleError(apiError('EDIT_CONFLICT'))).toBe(true)
    expect(isStaleError(apiError('INVALID_TRANSITION'))).toBe(true)
  })

  it('其他錯誤不視為資料過期', () => {
    expect(isStaleError(apiError('SLOT_FULL'))).toBe(false)
    expect(isStaleError(apiError('FORBIDDEN', 403))).toBe(false)
    expect(isStaleError(new Error('EDIT_CONFLICT'))).toBe(false)
  })
})

describe('isCapacityError（名額或服務問題）', () => {
  it('時段額滿、關閉或不接受該服務', () => {
    expect(isCapacityError(apiError('SLOT_FULL'))).toBe(true)
    expect(isCapacityError(apiError('SLOT_CLOSED'))).toBe(true)
    expect(isCapacityError(apiError('SERVICE_UNAVAILABLE'))).toBe(true)
  })

  it('版本衝突與時段重疊不是名額問題', () => {
    expect(isCapacityError(apiError('EDIT_CONFLICT'))).toBe(false)
    expect(isCapacityError(apiError('SLOT_OVERLAP'))).toBe(false)
  })
})

describe('bookingErrorMessage', () => {
  it('名額、服務類錯誤說明原本的預約沒有變更', () => {
    expect(bookingErrorMessage(apiError('SLOT_FULL'))).toContain('原本的預約沒有變更')
    expect(bookingErrorMessage(apiError('SLOT_CLOSED'))).toContain('已關閉')
    expect(bookingErrorMessage(apiError('SERVICE_UNAVAILABLE'))).toContain('原本的預約沒有變更')
  })

  it('時段重疊時說明共用接待資源、前後相接可以', () => {
    expect(bookingErrorMessage(apiError('SLOT_OVERLAP'))).toContain('前後相接可以')
  })

  it('版本衝突與狀態已改變顯示「已重新整理為最新狀態」', () => {
    expect(bookingErrorMessage(apiError('EDIT_CONFLICT'))).toBe(STALE_MESSAGE)
    expect(bookingErrorMessage(apiError('INVALID_TRANSITION'))).toBe(STALE_MESSAGE)
  })

  it('其他錯誤沿用伺服器或共用的訊息', () => {
    expect(bookingErrorMessage(apiError('VALIDATION_ERROR', 400, '原因請在 500 字以內'))).toBe('原因請在 500 字以內')
    expect(bookingErrorMessage(new NetworkError(new TypeError('fetch failed')))).toContain('無法連線')
    expect(bookingErrorMessage(new Error('內部細節'))).toBe('發生未預期的錯誤，請稍後再試。')
  })
})
