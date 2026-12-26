import { describe, expect, it } from 'vitest'
import { publicOfferings } from './content-public.mapper'
import { collectMediaRefs } from './content-refs'
import type { ServiceOfferingsDto } from './dto/payloads.dto'
import type { PublicMediaInfo } from './public-image'
import { defaultPayload, readPayload } from './validation/payload-validation'

const MEDIA_ID = '0b8a6f0e-3f63-4c0e-9a57-0a4f8f0f1c11'
const PHOTO = { mediaId: MEDIA_ID, alt: '供桌', focalX: 0.5, focalY: 0.5, zoom: 1 }
const item = (patch: Partial<ServiceOfferingsDto['items'][number]> = {}) => ({ name: '造庫法事', description: '', when: '', fee: '', image: null, ...patch })
const offerings = (items: ServiceOfferingsDto['items'], title = ''): ServiceOfferingsDto => ({ title, placement: 'BOTTOM', items })
const noMedia = new Map<string, PublicMediaInfo>()

describe('publicOfferings：官網拿到的項目格子', () => {
  it('沒有名稱的格子不公開，空白文字轉成 null，順序照後台', () => {
    const source = offerings([item({ name: ' 造庫法事 ', when: '每月初一' }), item({ name: ' ', description: '還沒填好' }), item({ name: '五行法補財庫' })], ' 其他補財庫法事 ')
    expect(publicOfferings(source, noMedia)).toEqual({
      title: '其他補財庫法事',
      placement: 'BOTTOM',
      items: [
        { name: '造庫法事', description: null, when: '每月初一', fee: null, image: null },
        { name: '五行法補財庫', description: null, when: null, fee: null, image: null },
      ],
    })
  })

  it('沒有設定、舊資料沒有欄位、或每一格都沒有名稱：一律為 null', () => {
    expect(publicOfferings(null, noMedia)).toBeNull()
    expect(publicOfferings(undefined, noMedia)).toBeNull()
    expect(publicOfferings(offerings([], '其他補財庫法事'), noMedia)).toBeNull()
    expect(publicOfferings(offerings([item({ name: '' })], '其他補財庫法事'), noMedia)).toBeNull()
  })

  it('格子的照片只在處理完成後公開', () => {
    const source = offerings([item({ image: PHOTO })])
    const info: PublicMediaInfo = { id: MEDIA_ID, ready: true, width: 1600, height: 1200, variants: [{ variant: 'w400', width: 400, height: 300 }] }
    expect(publicOfferings(source, new Map([[MEDIA_ID, info]]))?.items[0]?.image).toMatchObject({ mediaId: MEDIA_ID, alt: '供桌' })
    expect(publicOfferings(source, noMedia)?.items[0]?.image).toBeNull()
  })

  it('格子的照片登記為使用中（發布、刪除保護與公開讀取都靠它）；舊資料沒有欄位時不出錯', () => {
    const base = defaultPayload('SERVICE')
    const payload = readPayload('SERVICE', { ...base, offerings: offerings([item(), item({ image: PHOTO })]) })
    expect(payload && collectMediaRefs(payload)).toEqual([{ fieldPath: 'offerings.items.1.image', mediaId: MEDIA_ID }])
    const legacy = { ...base } as Record<string, unknown>
    delete legacy.offerings
    // Cloudflare 預覽站直接把保存的 JSON 交進來，不經過 readPayload 補值
    expect(collectMediaRefs(legacy as unknown as Parameters<typeof collectMediaRefs>[0])).toEqual([])
  })
})
