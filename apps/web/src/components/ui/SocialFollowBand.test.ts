import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SocialAccount } from '../../lib/public-content/types'
import SocialFollowBand from './SocialFollowBand'

/* 法會活動頁的社群提醒：依後台設定的 Instagram／Facebook 帳號產生按鈕 */

const ig: SocialAccount = { label: '南天宮', url: 'https://www.instagram.com/nantiangong/', handle: '@nantiangong' }
const ig2: SocialAccount = { label: null, url: 'https://www.instagram.com/heguang/', handle: '@heguang' }
const fb: SocialAccount = { label: null, url: 'https://www.facebook.com/nantiangong/', handle: '@nantiangong' }

function render(instagram: SocialAccount[], facebook: SocialAccount[]): string {
  return renderToStaticMarkup(createElement(SocialFollowBand, { instagram, facebook, className: 'wrap pb-20' }))
}

describe('SocialFollowBand', () => {
  it('兩個平台都沒有帳號：整塊不輸出，連外層留白也沒有', () => {
    expect(render([], [])).toBe('')
  })

  it('各一個帳號：有說明寫「平台・說明」，沒說明只寫平台名稱；另開新視窗並提示螢幕閱讀器', () => {
    const html = render([ig], [fb])
    expect(html).toContain('class="wrap pb-20"')
    expect(html).toContain('在社群上找到我們')
    expect(html).toContain('歡迎追蹤我們的 Instagram 與 Facebook。')
    expect(html).toContain('href="https://www.instagram.com/nantiangong/"')
    expect(html).toContain('href="https://www.facebook.com/nantiangong/"')
    expect(html).toContain('>Instagram・南天宮</span>')
    expect(html).toContain('>Facebook</span>')
    expect(html.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(2)
    expect(html.match(/（另開新視窗）/g)).toHaveLength(2)
    // 標題與區塊以 aria-labelledby 相連
    const id = /aria-labelledby="([^"]+)"/.exec(html)?.[1]
    expect(id).toBeTruthy()
    expect(html).toContain(`<h2 id="${id}"`)
  })

  it('只有一個平台：說明文字只提那個平台', () => {
    const html = render([], [fb])
    expect(html).toContain('歡迎追蹤我們的 Facebook。')
    expect(html).not.toContain('Instagram')
  })

  it('同一平台有多個帳號：按鈕加上說明，沒有說明時用帳號名稱', () => {
    const html = render([ig, ig2], [])
    expect(html).toContain('>Instagram・南天宮</span>')
    expect(html).toContain('>Instagram・@heguang</span>')
    expect(html).toContain('歡迎追蹤我們的 Instagram。')
  })

  it('同一平台兩個帳號說明相同：加上帳號名稱，兩個按鈕文字不會一樣', () => {
    const html = render([ig, { ...ig2, label: '南天宮' }], [])
    expect(html).toContain('>Instagram・南天宮（@nantiangong）</span>')
    expect(html).toContain('>Instagram・南天宮（@heguang）</span>')
  })
})
