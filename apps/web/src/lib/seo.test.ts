import { describe, expect, it } from 'vitest'
import type { MetaDescriptor } from 'react-router'
import { toChineseNumber, describeTemple } from './public-content/format'
import { hasHeroVariant, pickOgImage, toImageStyle, toObjectPosition, toSrcSet, toWideSrcSet, withoutHeroVariants, type PublicImage } from './public-content/image'
import type { PublicSite } from './public-content/types'
import { buildPlaceOfWorshipJsonLd, errorMeta, pageMeta, toDescription, type RootLoaderData } from './seo'

/* meta、canonical、OG 與 JSON-LD 全部由已發布資料衍生，不硬寫宮名、電話或網址 */

const APP_ORIGIN = 'https://temple.example'

function image(overrides: Partial<PublicImage> = {}): PublicImage {
  return {
    mediaId: '0b9a6f0e-3c1d-4d5e-9f00-1234567890ab',
    alt: '宮廟外觀',
    focalX: 0.3,
    focalY: 0.7,
    zoom: 1,
    width: 3000,
    height: 2000,
    src: '/media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w960',
    srcSet: [
      { url: '/media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w1600', width: 1600 },
      { url: '/media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w400', width: 400 },
      { url: '/media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w960', width: 960 },
    ],
    ...overrides,
  }
}

function site(overrides: { phoneDisplay?: string; phoneHref?: string; templeName?: string; ogImage?: PublicImage | null } = {}): PublicSite {
  return {
    info: {
      templeName: overrides.templeName ?? '測試宮道士壇・測試道室',
      shortName: '測試宮',
      subName: '道士壇・測試道室',
      phoneDisplay: overrides.phoneDisplay ?? '02-1234-5678',
      phoneHref: overrides.phoneHref ?? 'tel:+886212345678',
      lineUrl: 'https://lin.ee/test',
      instagramAccounts: [{ label: '測試宮', url: 'https://www.instagram.com/test/', handle: '@test' }],
      facebookAccounts: [{ label: '測試宮', url: 'https://www.facebook.com/testpage/', handle: '@testpage' }],
      address: '台北市文山區測試街1號3樓',
      addressLine1: '台北市文山區',
      addressLine2: '測試街1號',
      floor: '3樓',
      mapQuery: '台北市文山區測試街1號',
      mapsEmbedUrl: 'https://www.google.com/maps?q=x&output=embed',
      mapsDirectionsUrl: 'https://www.google.com/maps/dir/?api=1&destination=x',
      mrt: null,
      parking: null,
      openingHours: null,
    },
    temple: { principles: ['仁'], lineage: '正一道派', mainDeity: { name: '文衡聖帝', statueCount: 5, ancestralTemple: '祖廟' } },
    seo: { siteTitle: '測試宮｜主祀文衡聖帝', description: '網站預設描述', ogImage: overrides.ogImage === undefined ? image() : overrides.ogImage },
    headerTheme: { preset: 'PAPER', customColor: null },
  }
}

function matchesWith(siteData: PublicSite | null) {
  const root: RootLoaderData = { appOrigin: APP_ORIGIN, today: '2026-12-09', site: siteData }
  return [{ id: 'root', loaderData: root }]
}

function find(descriptors: MetaDescriptor[], key: string): string | undefined {
  for (const d of descriptors) {
    if ('title' in d && key === 'title') return String(d.title)
    if ('name' in d && d.name === key && 'content' in d) return String(d.content)
    if ('property' in d && d.property === key && 'content' in d) return String(d.content)
    if ('tagName' in d && d.tagName === 'link' && key === 'canonical' && 'href' in d) return String(d.href)
  }
  return undefined
}

describe('pageMeta', () => {
  it('首頁使用已發布的網站標題、預設描述與分享圖，canonical 用 APP_ORIGIN', () => {
    const meta = pageMeta({ pathname: '/', matches: matchesWith(site()) })
    expect(find(meta, 'title')).toBe('測試宮｜主祀文衡聖帝')
    expect(find(meta, 'description')).toBe('網站預設描述')
    expect(find(meta, 'og:site_name')).toBe('測試宮道士壇・測試道室')
    expect(find(meta, 'canonical')).toBe('https://temple.example/')
    expect(find(meta, 'og:url')).toBe('https://temple.example/')
    // 取寬度 ≥ 1200 的最小衍生圖，並換成絕對網址
    expect(find(meta, 'og:image')).toBe('https://temple.example/media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w1600')
    expect(find(meta, 'og:image:width')).toBe('1600')
    expect(find(meta, 'og:image:height')).toBe('1067')
    expect(find(meta, 'og:image:alt')).toBe('宮廟外觀')
  })

  it('內頁標題接上已發布宮名；頁面描述與分享圖優先於預設值', () => {
    const pageImage = image({ srcSet: [{ url: '/media/aaa/w960', width: 960 }], alt: '法會封面' })
    const meta = pageMeta({
      title: '祈福法會',
      description: '  法會\n說明  ',
      image: pageImage,
      pathname: '/events/qifu/',
      matches: matchesWith(site({ templeName: '新宮名' })),
      type: 'article',
    })
    expect(find(meta, 'title')).toBe('祈福法會｜新宮名')
    expect(find(meta, 'og:title')).toBe('祈福法會｜新宮名')
    expect(find(meta, 'description')).toBe('法會 說明')
    expect(find(meta, 'og:type')).toBe('article')
    expect(find(meta, 'canonical')).toBe('https://temple.example/events/qifu')
    expect(find(meta, 'og:image')).toBe('https://temple.example/media/aaa/w960')
  })

  it('沒有分享圖時不輸出 og:image', () => {
    const meta = pageMeta({ title: '聯絡', pathname: '/contact', matches: matchesWith(site({ ogImage: null })) })
    expect(find(meta, 'og:image')).toBeUndefined()
  })

  it('noindex 頁不輸出 canonical', () => {
    const meta = pageMeta({ title: '找不到', pathname: '/x', matches: matchesWith(site()), noindex: true })
    expect(find(meta, 'robots')).toBe('noindex')
    expect(find(meta, 'canonical')).toBeUndefined()
    expect(find(meta, 'og:url')).toBeUndefined()
  })

  it('錯誤頁 meta 帶 noindex 與已發布宮名', () => {
    expect(errorMeta('notFound', matchesWith(site()))).toEqual([
      { title: '找不到頁面｜測試宮道士壇・測試道室' },
      { name: 'robots', content: 'noindex' },
    ])
    expect(find(errorMeta('unavailable', []), 'title')).toBe('暫時無法顯示')
  })

  it('description 過長時截斷', () => {
    expect(toDescription('字'.repeat(200))).toHaveLength(120)
    expect(toDescription('   ')).toBeNull()
  })
})

describe('JSON-LD', () => {
  it('電話、地址、LINE 來自已發布設定，修改後不留舊值', () => {
    const json = JSON.parse(buildPlaceOfWorshipJsonLd(site({ phoneHref: 'tel:+886911222333' }), APP_ORIGIN)) as Record<string, unknown>
    expect(json).toMatchObject({
      '@type': 'PlaceOfWorship',
      name: '測試宮道士壇・測試道室',
      url: 'https://temple.example/',
      telephone: '+886911222333',
      address: { streetAddress: '測試街1號3樓', addressLocality: '台北市文山區', addressCountry: 'TW' },
      sameAs: ['https://lin.ee/test', 'https://www.instagram.com/test/', 'https://www.facebook.com/testpage/'],
      image: 'https://temple.example/media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w1600',
    })
    expect(JSON.stringify(json)).not.toContain('0965')
  })

  it('跳脫 < 避免提前結束 script 標籤', () => {
    const output = buildPlaceOfWorshipJsonLd(site({ templeName: '</script><script>alert(1)</script>' }), APP_ORIGIN)
    expect(output).not.toContain('</script>')
    expect((JSON.parse(output) as { name: string }).name).toBe('</script><script>alert(1)</script>')
  })
})

describe('回應式圖片', () => {
  it('srcset 依寬度排序並略過不安全網址', () => {
    const value = image({ srcSet: [...image().srcSet, { url: '//evil.example/x', width: 2400 }, { url: 'javascript:alert(1)', width: 100 }] })
    expect(toSrcSet(value)).toBe(
      '/media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w400 400w, /media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w960 960w, /media/0b9a6f0e-3c1d-4d5e-9f00-1234567890ab/w1600 1600w',
    )
  })

  it('原圖較小、數個衍生圖寬度相同時，srcset 每個寬度只列一次（保留排序在前的那張）', () => {
    const value = image({
      srcSet: [
        { url: '/media/a/w400', width: 267 },
        { url: '/media/a/w960', width: 400 },
        { url: '/media/a/w1600', width: 400 },
        { url: '/media/a/w2400', width: 400 },
      ],
    })
    expect(toSrcSet(value)).toBe('/media/a/w400 267w, /media/a/w960 400w')
  })

  it('焦點轉成 object-position，超出範圍時夾在 0–100%', () => {
    expect(toObjectPosition({ focalX: 0.3, focalY: 0.7 })).toBe('30% 70%')
    expect(toObjectPosition({ focalX: -1, focalY: 2 })).toBe('0% 100%')
    expect(toObjectPosition({ focalX: Number.NaN, focalY: 0.5 })).toBe('50% 50%')
  })

  it('放大倍率：1 倍只設 object-position；放大時以焦點為原點 scale，倍率夾在 1–3', () => {
    expect(toImageStyle({ focalX: 0.3, focalY: 0.7, zoom: 1 })).toEqual({ objectPosition: '30% 70%' })
    expect(toImageStyle({ focalX: 0.3, focalY: 0.7, zoom: 1.5 })).toEqual({ objectPosition: '30% 70%', transformOrigin: '30% 70%', scale: '1.5' })
    expect(toImageStyle({ focalX: 0.5, focalY: 0.5, zoom: 9 })).toMatchObject({ scale: '3' })
    expect(toImageStyle({ focalX: 0.5, focalY: 0.5, zoom: Number.NaN })).toEqual({ objectPosition: '50% 50%' })
  })

  it('首頁主視覺：srcset 含高解析整張圖 hero-full-*；4:3 橫幅另成一組，同樣略過不安全網址', () => {
    const value = image({
      srcSet: [
        { url: '/media/a/w400', width: 400 },
        { url: '/media/a/hero-full-2400', width: 2400 },
        { url: '/media/a/w1600', width: 1599 },
      ],
      wideSrcSet: [
        { url: '/media/a/hero-0380-3840', width: 3840 },
        { url: '//evil.example/x', width: 2880 },
        { url: '/media/a/hero-0380-1920', width: 1920 },
        { url: '/media/a/hero-0380-1920b', width: 1920 },
      ],
    })
    expect(toSrcSet(value)).toBe('/media/a/w400 400w, /media/a/w1600 1599w, /media/a/hero-full-2400 2400w')
    expect(toWideSrcSet(value)).toBe('/media/a/hero-0380-1920 1920w, /media/a/hero-0380-3840 3840w')
    expect(toWideSrcSet(image())).toBe('')
    // 分享預覽圖仍挑一般衍生圖（≥1200 中最小的一張）
    expect(pickOgImage(value)?.path).toBe('/media/a/w1600')
  })

  it('高解析版（hero-*）的網址判斷與移除：只認衍生圖名稱的格式', () => {
    expect(hasHeroVariant('/media/a/hero-full-2400')).toBe(true)
    expect(hasHeroVariant('/media/a/hero-0380-5046')).toBe(true)
    expect(hasHeroVariant('/media/a/w400 400w, /media/a/hero-full-2400 2400w')).toBe(true)
    expect(hasHeroVariant('/media/a/w2400')).toBe(false)
    expect(hasHeroVariant('/media/hero-x/w960')).toBe(false)
    expect(hasHeroVariant('/media/a/hero-full-2400x')).toBe(false)
    const value = image({ srcSet: [{ url: '/media/a/w1600', width: 1599 }, { url: '/media/a/hero-full-2400', width: 2400 }] })
    expect(withoutHeroVariants(value).srcSet).toEqual([{ url: '/media/a/w1600', width: 1599 }])
    expect(value.srcSet).toHaveLength(2)
  })

  it('沒有 ≥1200 的衍生圖時取最大的一張', () => {
    expect(pickOgImage(image({ srcSet: [{ url: '/media/a/w400', width: 400 }, { url: '/media/a/w960', width: 960 }] }))?.path).toBe('/media/a/w960')
  })
})

describe('由清單衍生的文字', () => {
  it('數量轉成中文數字', () => {
    expect(['六', '九', '十', '十二', '二十', '二十三'].join()).toBe([6, 9, 10, 12, 20, 23].map(toChineseNumber).join())
  })

  it('宮廟介紹只使用已發布的事實', () => {
    expect(
      describeTemple({ templeName: '測試宮', mainDeityName: '文衡聖帝', statueCount: 5, ancestralTemple: '台南漚汪文衡殿', lineage: '台北正一道派' }),
    ).toBe('測試宮主祀文衡聖帝，奉祀五尊，祖廟為台南漚汪文衡殿，屬台北正一道派。')
    expect(describeTemple({ templeName: '測試宮', mainDeityName: null, statueCount: null, ancestralTemple: null, lineage: null })).toBe('測試宮。')
  })
})
