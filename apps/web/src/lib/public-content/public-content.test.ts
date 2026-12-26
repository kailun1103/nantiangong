import { isRouteErrorResponse } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ApiError, NetworkError } from '../api/errors'
import { toRouteError } from '../routeErrors'
import { buildSitemapXml } from '../../pages/SitemapRoute'
import { toEventDetail, toImage, toServiceSummary, toSiteInfo } from './mappers'
import { editPathOf, parsePreviewKind, previewKindParam } from './preview'

/* 公開資料的轉換、錯誤對應與 sitemap */

describe('DTO 轉換', () => {
  it('未確認的文字欄位（空字串）轉成 null，畫面顯示洽詢提示', () => {
    const info = toSiteInfo({
      templeName: '測試宮',
      shortName: '測試宮',
      subName: '',
      phoneDisplay: '02-1234-5678',
      phoneHref: 'tel:+886212345678',
      lineUrl: 'https://lin.ee/test',
      instagramAccounts: [
        { label: '  南天宮 ', url: 'https://www.instagram.com/nantiangong/' },
        { label: '', url: 'https://instagram.com/heguang?igsh=x' },
        { label: '未填網址', url: '  ' },
      ],
      facebookAccounts: [
        { label: ' 南天宮', url: 'https://www.facebook.com/nantiangong/' },
        { label: '', url: 'https://www.facebook.com/profile.php?id=100064000000000' },
        { label: '未填網址', url: '' },
      ],
      address: '台北市測試街1號',
      addressLine1: '台北市',
      addressLine2: '測試街1號',
      floor: '',
      mapQuery: '台北市測試街1號',
      mapsEmbedUrl: 'https://www.google.com/maps?q=x&output=embed',
      mapsDirectionsUrl: 'https://www.google.com/maps/dir/?api=1&destination=x',
      mrt: '  ',
      parking: null,
      openingHours: '每日 9:00–17:00',
    })
    expect(info.floor).toBeNull()
    expect(info.mrt).toBeNull()
    expect(info.parking).toBeNull()
    expect(info.openingHours).toBe('每日 9:00–17:00')
    // Instagram：網址空白的帳號不顯示；說明空白轉成 null；顯示 @帳號
    expect(info.instagramAccounts).toEqual([
      { label: '南天宮', url: 'https://www.instagram.com/nantiangong/', handle: '@nantiangong' },
      { label: null, url: 'https://instagram.com/heguang?igsh=x', handle: '@heguang' },
    ])
    // Facebook：同樣規則；看不出專頁名稱時顯示網址
    expect(info.facebookAccounts).toEqual([
      { label: '南天宮', url: 'https://www.facebook.com/nantiangong/', handle: '@nantiangong' },
      {
        label: null,
        url: 'https://www.facebook.com/profile.php?id=100064000000000',
        handle: 'www.facebook.com/profile.php?id=100064000000000',
      },
    ])
  })

  it('服務代表字未填時用名稱第一個字；預約資訊只保留特定日期標記', () => {
    const summary = toServiceSummary({
      id: 'c1d2e3f4-0000-4000-8000-000000000001',
      slug: 'mingpan',
      name: '命盤論事',
      mark: '',
      tagline: '以命盤為本。',
      image: null,
      sortOrder: 0,
      booking: { serviceId: 'c1d2e3f4-0000-4000-8000-000000000002', enabled: true, specialDateOnly: false, allowMultiSlot: false },
    })
    expect(summary).toEqual({ slug: 'mingpan', name: '命盤論事', mark: '命', tagline: '以命盤為本。', specialDateOnly: false, image: null })
  })

  it('活動報名連結缺文字或網址時視為沒有', () => {
    const event = toEventDetail({
      id: 'c1d2e3f4-0000-4000-8000-000000000003',
      slug: 'qifu',
      title: '祈福法會',
      date: '2026-12-20',
      startTime: null,
      endTime: null,
      location: '本宮',
      summary: '摘要',
      cover: null,
      upcoming: true,
      isDemo: false,
      description: null,
      registration: '',
      registrationLink: { label: '', href: '/contact' },
      seo: { title: '', description: null, ogImage: null },
    })
    expect(event.registration).toBeNull()
    expect(event.registrationLink).toBeNull()
    expect(event.seo).toEqual({ title: null, description: null, ogImage: null })
  })

  it('首頁主視覺的 4:3 高解析橫幅（wideSrcSet）原樣帶到官網；沒有或空陣列時不加這個欄位', () => {
    const dto = {
      mediaId: 'm',
      alt: '外觀',
      focalX: 0.5,
      focalY: 0.38,
      zoom: 1,
      width: 5046,
      height: 7572,
      src: '/media/m/w1600',
      srcSet: [
        { url: '/media/m/w1600', width: 1599 },
        { url: '/media/m/hero-full-2400', width: 2400 },
      ],
    }
    const wide = [
      { url: '/media/m/hero-0380-1920', width: 1920 },
      { url: '/media/m/hero-0380-5046', width: 5046 },
    ]
    expect(toImage({ ...dto, wideSrcSet: wide })).toEqual({ ...dto, wideSrcSet: wide })
    expect(toImage(dto)).not.toHaveProperty('wideSrcSet')
    expect(toImage({ ...dto, wideSrcSet: [] })).not.toHaveProperty('wideSrcSet')
    expect(toImage(dto)?.srcSet).toEqual(dto.srcSet)
    const fast = { ...dto, wideSrcSet: wide, wideAvifSrcSet: [{ url: '/assets/hero-0380-2880.avif', width: 2880 }], placeholder: 'data:image/webp;base64,AAAA' }
    expect(toImage(fast)).toEqual(fast)
  })
})

describe('公開 API 錯誤對應', () => {
  function statusOf(value: unknown): number | undefined {
    if (isRouteErrorResponse(value)) return value.status
    // data(body, { status }) 回傳 { type: 'DataWithResponseInit', data, init }
    if (typeof value !== 'object' || value === null || !('init' in value)) return undefined
    const init = value.init
    if (typeof init !== 'object' || init === null || !('status' in init) || typeof init.status !== 'number') return undefined
    return init.status
  }

  it('404（未發布、下架、不存在）回真正的 404', () => {
    expect(statusOf(toRouteError(new ApiError({ status: 404, code: 'NOT_FOUND', message: '找不到' })))).toBe(404)
  })

  it('API 無法連線或 5xx 回 503，不偽裝成沒有資料', () => {
    expect(statusOf(toRouteError(new NetworkError(new TypeError('fetch failed'))))).toBe(503)
    expect(statusOf(toRouteError(new ApiError({ status: 502, code: 'API_UNAVAILABLE', message: 'x' })))).toBe(503)
  })

  it('其他未預期錯誤原樣丟出', () => {
    const error = new Error('bug')
    expect(toRouteError(error)).toBe(error)
  })
})

describe('sitemap', () => {
  it('列出完整網址、去除重複並跳脫特殊字元', () => {
    const xml = buildSitemapXml('https://temple.example', ['/', '/services/a&b', '/services/a&b', '/events/qifu'])
    expect(xml).toContain('<loc>https://temple.example/</loc>')
    expect(xml).toContain('<loc>https://temple.example/services/a&amp;b</loc>')
    expect(xml.match(/services\/a&amp;b/g)).toHaveLength(1)
    expect(xml).toContain('<loc>https://temple.example/events/qifu</loc>')
    expect(xml).not.toContain('/admin')
  })
})

describe('預覽網址', () => {
  it('接受 content-ui 使用的小寫 kind', () => {
    expect(parsePreviewKind('site-settings')).toBe('SITE_SETTINGS')
    expect(parsePreviewKind('event')).toBe('EVENT')
    expect(parsePreviewKind('unknown')).toBeNull()
    expect(previewKindParam('SITE_SETTINGS')).toBe('site-settings')
  })

  it('回到編輯的後台路徑', () => {
    expect(editPathOf('SERVICE', 'abc')).toBe('/admin/content/services/abc')
    expect(editPathOf('HOME', 'abc')).toBe('/admin/content/home')
  })
})
