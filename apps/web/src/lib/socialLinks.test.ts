import { describe, expect, it } from 'vitest'
import type { SocialAccount } from './public-content/types'
import { socialLinks } from './socialLinks'

/* 社群按鈕：頁尾與法會活動頁共用的排列與區分文字 */

const ig = (label: string | null, handle: string): SocialAccount => ({
  label,
  url: `https://www.instagram.com/${handle.slice(1)}/`,
  handle,
})
const fb = (label: string | null, handle: string): SocialAccount => ({
  label,
  url: `https://www.facebook.com/${handle.slice(1)}/`,
  handle,
})

describe('socialLinks', () => {
  it('Instagram 在前、Facebook 在後，各依後台順序；有說明就用說明', () => {
    const links = socialLinks([ig('道士', '@chen'), ig('南天宮', '@temple')], [fb('南天宮', '@page')])
    expect(links.map(({ platform, name, detail }) => [platform, name, detail])).toEqual([
      ['instagram', 'Instagram', '道士'],
      ['instagram', 'Instagram', '南天宮'],
      ['facebook', 'Facebook', '南天宮'],
    ])
    expect(links[0].url).toBe('https://www.instagram.com/chen/')
  })

  it('沒填說明：同平台只有一個帳號時不另外區分，有多個帳號時用帳號名稱', () => {
    expect(socialLinks([ig(null, '@only')], []).map((link) => link.detail)).toEqual([null])
    expect(socialLinks([ig(null, '@a'), ig('南天宮', '@b')], []).map((link) => link.detail)).toEqual(['@a', '南天宮'])
  })

  it('同平台兩個帳號說明相同：加上帳號名稱；不同平台說明相同不受影響', () => {
    const links = socialLinks([ig('南天宮', '@a'), ig('南天宮', '@b')], [fb('南天宮', '@c')])
    expect(links.map((link) => link.detail)).toEqual(['南天宮（@a）', '南天宮（@b）', '南天宮'])
  })

  it('都沒有帳號：空陣列', () => {
    expect(socialLinks([], [])).toEqual([])
  })
})
