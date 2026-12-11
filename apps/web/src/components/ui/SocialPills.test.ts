import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SocialAccount } from '../../lib/public-content/types'
import SocialPills from './SocialPills'

/* 社群與官方 LINE 的圓角按鈕：頁尾、首頁聯絡區塊與聯絡頁共用 */

const lineUrl = 'https://lin.ee/test'
const ig: SocialAccount = { label: '道士', url: 'https://www.instagram.com/chen/', handle: '@chen' }
const fb: SocialAccount = { label: null, url: 'https://www.facebook.com/nantiangong/', handle: '@nantiangong' }

function render(instagram: SocialAccount[], facebook: SocialAccount[]): string {
  return renderToStaticMarkup(createElement(SocialPills, { instagram, facebook, lineUrl }))
}

describe('SocialPills', () => {
  it('Instagram、Facebook 排在官方 LINE 左邊，全部另開新視窗', () => {
    const html = render([ig], [fb])
    const order = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1])
    expect(order).toEqual(['https://www.instagram.com/chen/', 'https://www.facebook.com/nantiangong/', lineUrl])
    expect(html.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(3)
    expect(html.match(/（另開新視窗）/g)).toHaveLength(3)
    expect(html).toContain('aria-label="社群與官方 LINE"')
  })

  it('有說明：畫面顯示說明，平台名稱只給螢幕閱讀器；沒說明的單一帳號顯示平台名稱', () => {
    const html = render([ig], [fb])
    expect(html).toContain('<span class="sr-only">Instagram </span>道士')
    expect(html).toContain('</svg>Facebook<span class="sr-only">')
    expect(html).toContain('官方 LINE')
  })

  it('沒有社群帳號：仍顯示官方 LINE', () => {
    const html = render([], [])
    expect(html.match(/<li/g)).toHaveLength(1)
    expect(html).toContain(`href="${lineUrl}"`)
  })
})
