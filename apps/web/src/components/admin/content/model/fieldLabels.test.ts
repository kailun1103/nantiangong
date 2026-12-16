import { describe, expect, it } from 'vitest'
import { initialPayload } from '../../../../hooks/admin/content/api'
import { labelForPath } from './issues'
import { FIELD_LABELS, TITLE_OF } from './fieldLabels'

/*
 * 列表與頁首顯示的名稱，以及發布前檢查、差異比對使用的欄位名稱。
 */

describe('TITLE_OF（列表與頁首的名稱）', () => {
  it('多筆內容取各自的名稱欄位；道長有道號時一併顯示', () => {
    expect(TITLE_OF.EVENT(initialPayload('EVENT', { title: '中元普度' }))).toBe('中元普度')
    expect(TITLE_OF.SERVICE(initialPayload('SERVICE', { name: '補運祭改' }))).toBe('補運祭改')
    expect(TITLE_OF.DEITY(initialPayload('DEITY', { name: '清水祖師' }))).toBe('清水祖師')
    expect(TITLE_OF.PRIEST(initialPayload('PRIEST', { name: '林道長', daoName: '玄清' }))).toBe('林道長（玄清）')
    expect(TITLE_OF.PRIEST(initialPayload('PRIEST', { name: '林道長' }))).toBe('林道長')
  })

  it('單筆內容使用固定名稱', () => {
    expect(TITLE_OF.HOME(initialPayload('HOME', {}))).toBe('首頁')
    expect(TITLE_OF.TEMPLE(initialPayload('TEMPLE', { name: '南天宮' }))).toBe('宮廟沿革')
    expect(TITLE_OF.SITE_SETTINGS(initialPayload('SITE_SETTINGS', {}))).toBe('網站資訊與 SEO')
  })
})

describe('FIELD_LABELS（欄位名稱）', () => {
  it('發布前檢查回報的巢狀欄位能對應到看得懂的名稱', () => {
    expect(labelForPath('bookingWindow.days', FIELD_LABELS.SITE_SETTINGS)).toBe('預約窗口・可預約天數')
    expect(labelForPath('instagramAccounts.1.url', FIELD_LABELS.SITE_SETTINGS)).toBe('Instagram 網址')
    expect(labelForPath('seo.ogImage', FIELD_LABELS.SITE_SETTINGS)).toBe('預設分享圖（OG）')
    expect(labelForPath('headerTheme.customColor', FIELD_LABELS.SITE_SETTINGS)).toBe('頂端列自訂底色')
    expect(labelForPath('headerTheme.preset', FIELD_LABELS.SITE_SETTINGS)).toBe('頂端列配色')
  })
})
