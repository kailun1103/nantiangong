import { describe, expect, it } from 'vitest'
import {
  API_KIND_OF,
  anyContentKindFromPath,
  contentKindFromPath,
  editPath,
  isAnyContentKind,
  kindFromApi,
  listPath,
  previewPath,
  revisionsPath,
} from './kinds'
import { readListSearch } from './navigation'

/*
 * 內容種類與後台網址：
 * - 網址的種類（events、site-settings）與 API 種類（EVENT、SITE_SETTINGS）互相轉換；
 * - 單筆內容（首頁、宮廟沿革、網站設定）固定一個網址，多筆內容帶 id（經過編碼）；
 * - 預覽網址的 revisionId 經過編碼。
 */

describe('種類轉換', () => {
  it('API 種類 → 網址種類，每一種都能來回轉換', () => {
    expect(kindFromApi('EVENT')).toBe('events')
    expect(kindFromApi('SITE_SETTINGS')).toBe('site-settings')
    for (const [kind, apiKind] of Object.entries(API_KIND_OF)) expect(kindFromApi(apiKind)).toBe(kind)
  })

  it('未知的 API 種類直接報錯', () => {
    // @ts-expect-error 刻意傳入契約以外的值
    expect(() => kindFromApi('NEWS')).toThrow('未知的內容種類')
  })

  it('從網址取出種類：多筆內容與任一內容分開判斷', () => {
    expect(contentKindFromPath('/admin/content/events/abc')).toBe('events')
    expect(contentKindFromPath('/admin/content/home')).toBeUndefined()
    expect(anyContentKindFromPath('/admin/content/home')).toBe('home')
    expect(anyContentKindFromPath('/admin/content/news')).toBeUndefined()
    expect(isAnyContentKind(undefined)).toBe(false)
  })
})

describe('後台網址', () => {
  it('多筆內容的編輯與版本頁帶 id，id 經過編碼', () => {
    expect(listPath('services')).toBe('/admin/content/services')
    expect(editPath('events', 'a/b?c')).toBe('/admin/content/events/a%2Fb%3Fc')
    expect(revisionsPath('events', 'e-1')).toBe('/admin/content/events/e-1/revisions')
  })

  it('單筆內容固定在 /admin/content/<kind>，不帶 id', () => {
    expect(editPath('home', 'whatever-id')).toBe('/admin/content/home')
    expect(revisionsPath('site-settings', 'x')).toBe('/admin/content/site-settings/revisions')
  })

  it('預覽網址使用 API 種類的小寫（SITE_SETTINGS → site-settings），revisionId 經過編碼', () => {
    expect(previewPath('site-settings', 'singleton')).toBe('/admin/preview/site-settings/singleton')
    expect(previewPath('deities', 'd-1', 'rev 1&x')).toBe('/admin/preview/deity/d-1?revisionId=rev%201%26x')
  })
})

describe('readListSearch（從詳細頁返回列表時保留篩選）', () => {
  it('只接受以 ? 開頭的查詢字串', () => {
    expect(readListSearch({ listSearch: '?status=PUBLISHED&page=2' })).toBe('?status=PUBLISHED&page=2')
    expect(readListSearch({ listSearch: '//evil.example' })).toBe('')
    expect(readListSearch({ listSearch: 3 })).toBe('')
    expect(readListSearch(null)).toBe('')
    expect(readListSearch('?page=2')).toBe('')
  })
})
