import { describe, expect, it } from 'vitest'
import { contentKeys } from '../content/keys'
import { bookingKeys } from './keys'

/*
 * 快取 key 的前綴關係：變更成功後以「前綴」讓相關畫面一起重新取得資料。
 * key 的形狀一改，重新整理就會默默失效（畫面顯示舊名額、舊狀態），這裡把依賴的關係固定下來。
 */

function startsWith(key: readonly unknown[], prefix: readonly unknown[]): boolean {
  return prefix.every((part, index) => Object.is(key[index], part))
}

describe('bookingKeys（預約後台）', () => {
  it('所有預約相關的 key 都在 booking 前綴下：改預約或時段後總覽、列表、時段名額一起更新', () => {
    const keys = [
      bookingKeys.dashboard,
      bookingKeys.appointmentList({ status: 'PENDING' }),
      bookingKeys.appointment('a-1'),
      bookingKeys.appointmentLogs('a-1'),
      bookingKeys.slotList({ from: '2026-12-01' }),
      bookingKeys.slot('s-1'),
      bookingKeys.serviceList,
      bookingKeys.service('svc-1'),
    ]
    for (const key of keys) expect(startsWith(key, bookingKeys.all)).toBe(true)
    expect(startsWith(bookingKeys.appointmentList({}), bookingKeys.appointments)).toBe(true)
    expect(startsWith(bookingKeys.slot('s-1'), bookingKeys.slots)).toBe(true)
  })

  it('詳細資料的 key 第 3 段為 detail、第 4 段為 id（變更後「略過剛更新的那一筆」依此判斷）', () => {
    for (const key of [bookingKeys.appointment('x-1'), bookingKeys.slot('x-1'), bookingKeys.service('x-1')]) {
      expect(key[2]).toBe('detail')
      expect(key[3]).toBe('x-1')
    }
    expect(bookingKeys.appointmentLogs('x-1')[2]).not.toBe('detail')
  })
})

describe('contentKeys（內容後台）', () => {
  it('列表、引用選單與版本清單都在各自的前綴下，發布或修改後會一起重新取得', () => {
    expect(startsWith(contentKeys.list('EVENT', { page: 2 }), contentKeys.lists('EVENT'))).toBe(true)
    expect(startsWith(contentKeys.options('DEITY', 'MAIN'), ['content', 'DEITY', 'options'])).toBe(true)
    expect(startsWith(contentKeys.revisions('EVENT', 'e-1'), ['content', 'EVENT', 'revisions'])).toBe(true)
    for (const key of [contentKeys.detail('EVENT', 'e-1'), contentKeys.review, contentKeys.singleton('HOME')]) {
      expect(startsWith(key, contentKeys.all)).toBe(true)
    }
  })

  it('不同種類的列表互不影響', () => {
    expect(startsWith(contentKeys.list('SERVICE', {}), contentKeys.lists('EVENT'))).toBe(false)
  })
})
