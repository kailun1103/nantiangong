import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PublicImage } from '../../lib/public-content/image'
import type { DeityView } from '../../lib/public-content/types'
import DeityPhotoButton from './DeityPhotoButton'

/* 神明照片按鈕：有可用照片才可點（E2E 依 data-deity-trigger 與按鈕名稱定位），沒有照片只顯示佔位圖 */

const image: PublicImage = {
  mediaId: '00000000-0000-4000-8000-000000000001',
  alt: '',
  focalX: 0.5,
  focalY: 0.5,
  zoom: 1,
  width: 1600,
  height: 2000,
  src: '/media/00000000-0000-4000-8000-000000000001/w1600',
  srcSet: [{ url: '/media/00000000-0000-4000-8000-000000000001/w960', width: 960 }],
}

function deityOf(patch: Partial<DeityView> = {}): DeityView {
  return {
    slug: 'wenheng',
    name: '文衡聖帝',
    category: 'MAIN',
    description: null,
    image,
    statueCount: null,
    ancestralTemple: null,
    ...patch,
  }
}

function render(deity: DeityView, extra: { alt?: string; compact?: boolean } = {}): string {
  return renderToStaticMarkup(
    createElement(DeityPhotoButton, { deity, sizes: '100vw', className: 'aspect-[4/5]', onOpen: () => {}, ...extra }),
  )
}

describe('DeityPhotoButton', () => {
  it('有照片：照片上疊一個可點的按鈕，名稱為「放大檢視…照片」，照片開啟微放大', () => {
    const html = render(deityOf(), { alt: '主祀神明文衡聖帝' })
    expect(html).toContain('data-deity-trigger="wenheng"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('type="button"')
    expect(html).toContain('放大檢視文衡聖帝照片')
    expect(html).toContain('alt="主祀神明文衡聖帝"')
    expect(html).toContain('zoom-media')
    expect(html).toContain('aspect-[4/5]')
    // 按鈕疊在照片旁邊，不包住照片（button 裡不可以有 div）
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<div/s)
  })

  it('沒有照片或網址不安全：只顯示佔位圖，不可點、不放大', () => {
    for (const deity of [deityOf({ image: null }), deityOf({ image: { ...image, src: 'https://example.com/a.jpg' } })]) {
      const html = render(deity)
      expect(html).not.toContain('<button')
      expect(html).not.toContain('data-deity-trigger')
      expect(html).not.toContain('zoom-media')
      expect(html).toContain('文衡聖帝（照片待提供）')
    }
  })
})
