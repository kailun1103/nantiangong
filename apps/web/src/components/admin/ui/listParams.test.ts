import { describe, expect, it } from 'vitest'
import { hasActiveFilters, pageWindow, parseListParams, toListQuery, type ListParamsConfig } from './listParams'

const config: ListParamsConfig<'status' | 'q'> = {
  filters: { status: '', q: '' },
  sortKeys: ['createdAt', 'date'],
  defaultSort: { key: 'createdAt', direction: 'desc' },
}

describe('列表參數', () => {
  it('沒有查詢字串時使用預設值', () => {
    const params = parseListParams(new URLSearchParams(), config)
    expect(params).toEqual({ page: 1, pageSize: 20, sort: { key: 'createdAt', direction: 'desc' }, filters: { status: '', q: '' } })
    expect(hasActiveFilters(params, config)).toBe(false)
  })

  it('讀取篩選、頁碼、每頁筆數與排序', () => {
    const params = parseListParams(new URLSearchParams('status=PENDING&q=%20王%20&page=3&pageSize=50&sort=date&order=asc&other=x'), config)
    expect(params).toEqual({ page: 3, pageSize: 50, sort: { key: 'date', direction: 'asc' }, filters: { status: 'PENDING', q: '王' } })
    expect(hasActiveFilters(params, config)).toBe(true)
    expect(toListQuery(params)).toEqual({ page: 3, pageSize: 50, sort: 'date', order: 'asc', status: 'PENDING', q: '王' })
  })

  it('不合法的值回到預設', () => {
    const params = parseListParams(new URLSearchParams('page=0&pageSize=30&sort=password'), config)
    expect(params.page).toBe(1)
    expect(params.pageSize).toBe(20)
    expect(params.sort).toEqual({ key: 'createdAt', direction: 'desc' })
  })
})

describe('分頁按鈕', () => {
  it('頁數少時全部顯示', () => {
    expect(pageWindow(2, 3)).toEqual([1, 2, 3])
  })

  it('頁數多時以省略號表示', () => {
    expect(pageWindow(5, 10)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10])
    expect(pageWindow(1, 10)).toEqual([1, 2, 'gap', 10])
  })
})
