import { describe, expect, it } from 'vitest'
import { publicServicesBanner } from './content-public.mapper'
import { collectMediaRefs } from './content-refs'
import type { PublicMediaInfo } from './public-image'
import { defaultPayload, readPayload } from './validation/payload-validation'

const MEDIA_ID = '0b8a6f0e-3f63-4c0e-9a57-0a4f8f0f1c11'
const PHOTO = { mediaId: MEDIA_ID, alt: '神像', focalX: 0.5, focalY: 0.1, zoom: 1 }
const info: PublicMediaInfo = { id: MEDIA_ID, ready: true, width: 1600, height: 2400, variants: [{ variant: 'w960', width: 640, height: 960 }] }

describe('服務項目頁橫幅', () => {
  it('照片處理完成後才公開；空白文字轉成 null，由官網顯示預設說明', () => {
    expect(publicServicesBanner({ image: PHOTO, text: ' 每月都有科儀 ' }, new Map([[MEDIA_ID, info]]))).toMatchObject({
      image: { mediaId: MEDIA_ID, alt: '神像', focalY: 0.1 },
      text: '每月都有科儀',
    })
    expect(publicServicesBanner({ image: PHOTO, text: ' ' }, new Map())).toEqual({ image: null, text: null })
  })

  it('之前保存的網站資訊沒有這個欄位：視為沒有橫幅', () => {
    expect(publicServicesBanner(undefined, new Map())).toEqual({ image: null, text: null })
  })

  it('橫幅照片登記為使用中（發布、刪除保護與公開讀取都靠它）；舊資料沒有欄位時不出錯', () => {
    const base = defaultPayload('SITE_SETTINGS')
    const payload = readPayload('SITE_SETTINGS', { ...base, servicesBanner: { image: PHOTO, text: '' } })
    expect(payload && collectMediaRefs(payload)).toEqual([{ fieldPath: 'servicesBanner.image', mediaId: MEDIA_ID }])
    const legacy = { ...base } as Record<string, unknown>
    delete legacy.servicesBanner
    // Cloudflare 預覽站直接把保存的 JSON 交進來，不經過 readPayload 補值
    expect(collectMediaRefs(legacy as unknown as Parameters<typeof collectMediaRefs>[0])).toEqual([])
  })
})
