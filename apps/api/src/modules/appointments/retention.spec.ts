import { describe, expect, it } from 'vitest'
import { retentionCutoff } from './retention'

describe('retentionCutoff（預約個資保存三年）', () => {
  it('以台北日期計算：滿三年的當天仍保留，隔天起清除', () => {
    // 台北 2029-12-26 23:59 → 2026-12-26 的預約還在；過了午夜才早於期限
    expect(retentionCutoff(new Date('2029-12-26T15:59:00Z')).toISOString()).toBe('2026-12-25T16:00:00.000Z')
    expect(retentionCutoff(new Date('2029-12-26T16:00:00Z')).toISOString()).toBe('2026-12-26T16:00:00.000Z')
  })

  it('2 月 29 日往前三年沒有同一天時用 2 月 28 日', () => {
    expect(retentionCutoff(new Date('2028-02-29T04:00:00Z')).toISOString()).toBe('2025-02-27T16:00:00.000Z')
  })
})
