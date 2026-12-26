import { describe, expect, it } from 'vitest'
import type { SiteSettingsPayload } from './payloads'
import { addressQueryOf, mapQueryMismatch, withAddressPatch } from './siteAddress'

/* 地址與地圖查詢文字：只改地址時，跟著地址的查詢文字要一起更新，地圖才不會指向舊地址 */

function payloadOf(patch: Partial<SiteSettingsPayload> = {}): SiteSettingsPayload {
  return {
    kind: 'SITE_SETTINGS',
    phoneDisplay: '',
    phoneTel: '',
    lineUrl: '',
    instagramAccounts: [],
    facebookAccounts: [],
    address: { line1: '台北市文山區', line2: '景福街162號', floor: '2樓' },
    mapQuery: '台北市文山區景福街162號',
    mrt: '',
    parking: '',
    openingHours: '',
    seo: { siteTitle: '', description: '', ogImage: null },
    privacyNotice: null,
    bookingNotice: '',
    bookingWindow: { startOffsetDays: 1, days: 30 },
    headerTheme: { preset: 'PAPER', customColor: '' },
    servicesBanner: { image: null, text: '' },
    ...patch,
  }
}

describe('addressQueryOf', () => {
  it('縣市區＋路街門牌，不含樓層', () => {
    expect(addressQueryOf({ line1: '甲市乙區', line2: '丙路1號', floor: '3樓' })).toBe('甲市乙區丙路1號')
  })
})

describe('withAddressPatch', () => {
  it('查詢文字與地址相同時，改路街門牌會一起更新', () => {
    const next = withAddressPatch(payloadOf(), { line2: '景福街200號' })
    expect(next.address).toEqual({ line1: '台北市文山區', line2: '景福街200號', floor: '2樓' })
    expect(next.mapQuery).toBe('台北市文山區景福街200號')
  })

  it('只改樓層時查詢文字不變（樓層不在查詢文字內）', () => {
    expect(withAddressPatch(payloadOf(), { floor: '3樓' }).mapQuery).toBe('台北市文山區景福街162號')
  })

  it('自訂過的查詢文字不動', () => {
    const next = withAddressPatch(payloadOf({ mapQuery: '南天宮 景美' }), { line2: '景福街200號' })
    expect(next.mapQuery).toBe('南天宮 景美')
  })

  it('查詢文字留空時維持留空（後端改用完整地址）', () => {
    expect(withAddressPatch(payloadOf({ mapQuery: '' }), { line2: '景福街200號' }).mapQuery).toBe('')
  })
})

describe('mapQueryMismatch', () => {
  it('查詢文字沒有包含目前的路街門牌時提醒', () => {
    expect(mapQueryMismatch(payloadOf({ address: { line1: '台北市文山區', line2: '景福街200號', floor: '' } }))).toBe(true)
  })

  it('包含路街門牌、留空或尚未填地址時不提醒', () => {
    expect(mapQueryMismatch(payloadOf())).toBe(false)
    expect(mapQueryMismatch(payloadOf({ mapQuery: '' }))).toBe(false)
    expect(mapQueryMismatch(payloadOf({ address: { line1: '', line2: '', floor: '' } }))).toBe(false)
  })
})
