import { describe, expect, it } from 'vitest'
import { formatPhone, isValidNormalizedPhone, isValidPhone, normalizePhone, phoneHref } from './phone'

describe('normalizePhone', () => {
  it.each([
    ['0912-345-678', '0912345678'],
    ['0912 345 678', '0912345678'],
    ['0912.345.678', '0912345678'],
    ['(02) 2345-6789', '0223456789'],
    ['+886 912 345 678', '0912345678'],
    ['+886-2-2345-6789', '0223456789'],
    ['886912345678', '0912345678'],
    ['(+886) 912-345-678', '0912345678'],
    ['（02）2345-6789', '0223456789'],
    ['（+886）912-345-678', '0912345678'],
    ['  0912345678  ', '0912345678'],
    ['\t0912 345　678', '0912345678'],
  ])('%s → %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected)
  })

  it('只保留數字，其他字元一律移除', () => {
    expect(normalizePhone('0912/345#678')).toBe('0912345678')
    expect(normalizePhone('')).toBe('')
    expect(normalizePhone('無')).toBe('')
  })

  it('886 只在開頭時換成 0', () => {
    expect(normalizePhone('0288612345')).toBe('0288612345')
  })
})

describe('isValidPhone', () => {
  it.each([
    '0912-345-678',
    '+886 912 345 678',
    '(02)2345-6789',
    '02-2345-678',
    '037-123-456',
    '04-2345-6789',
    '08-123-4567',
    '（+886）912-345-678',
    '（02）2345-6789',
  ])('接受 %s', (input) => {
    expect(isValidPhone(input)).toBe(true)
  })

  it.each([
    '',
    '0912-345-67',
    '0912-345-6789',
    '091234567',
    '01-2345-6789',
    '09-1234-567',
    '0223',
    '912345678',
    '+1 415 555 0100',
  ])('拒絕 %s', (input) => {
    expect(isValidPhone(input)).toBe(false)
  })

  it('已正規化的號碼直接檢查，不再處理分隔符號', () => {
    expect(isValidNormalizedPhone('0912345678')).toBe(true)
    expect(isValidNormalizedPhone('0912-345-678')).toBe(false)
  })
})

describe('formatPhone', () => {
  it('手機以 4-3-3 分段', () => {
    expect(formatPhone('+886912345678')).toBe('0912-345-678')
  })

  it('2 碼區碼的 10 碼市話以 2-4-4 分段', () => {
    expect(formatPhone('0223456789')).toBe('02-2345-6789')
  })

  it('其他長度的市話維持正規化後的數字', () => {
    expect(formatPhone('037-123-456')).toBe('037123456')
  })

  it('無法正規化時保留原字串', () => {
    expect(formatPhone(' 無 ')).toBe('無')
  })
})

describe('phoneHref', () => {
  it('有效號碼轉成國際格式 tel 連結', () => {
    expect(phoneHref('0912-345-678')).toBe('tel:+886912345678')
    expect(phoneHref('(02)2345-6789')).toBe('tel:+886223456789')
  })

  it('無效號碼不產生連結', () => {
    expect(phoneHref('12345')).toBeUndefined()
  })
})
