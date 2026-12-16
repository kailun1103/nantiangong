import { describe, expect, it } from 'vitest'
import {
  applyWorkspacePatch,
  ensureVisible,
  isIsoDate,
  isWorkspaceNavigation,
  navLabels,
  panelIdentity,
  parseWorkspaceSearch,
  rangeTitle,
  rangeTitleShort,
  shiftCursor,
  shortDay,
  startOfWeek,
  visibleRange,
  weekDays,
} from './useWorkspaceUrl'
import type { PanelState } from './types'

/*
 * 行事曆的網址狀態：重新整理或分享連結後畫面一樣；使用者亂改網址時不會壞掉；
 * 舊版時段頁的連結（?day=、?month=、?view=list&serviceId=、/admin/slots/:id 轉來的 panel=slot）仍然可用。
 */

const TODAY = '2026-12-16'
const ctx = { today: TODAY, narrow: false }
const parse = (search: string, narrow = false) => parseWorkspaceSearch(new URLSearchParams(search), { today: TODAY, narrow })
const apply = (search: string, patch: Parameters<typeof applyWorkspacePatch>[1]) => applyWorkspacePatch(new URLSearchParams(search), patch, ctx).toString()

describe('isIsoDate', () => {
  it('只接受存在的日期', () => {
    expect(isIsoDate('2026-12-16')).toBe(true)
    expect(isIsoDate('2028-02-29')).toBe(true)
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(isIsoDate('2026-13-01')).toBe(false)
    expect(isIsoDate('2026-1-01')).toBe(false)
    expect(isIsoDate('')).toBe(false)
    expect(isIsoDate(null)).toBe(false)
    // 9999 年底的月曆要算到 10000 年，日期工具會丟錯讓整頁壞掉
    expect(isIsoDate('9999-12-31')).toBe(false)
    expect(isIsoDate('0001-01-01')).toBe(false)
  })
})

describe('parseWorkspaceSearch（網址 → 畫面）', () => {
  it('沒有參數：月檢視、今天、沒有指定面板、全部服務', () => {
    expect(parse('')).toEqual({ view: 'month', cursor: TODAY, panel: { mode: 'none' }, serviceId: null })
  })

  it('手機窄螢幕沒有指定 view 時預設日檢視；有指定就照網址', () => {
    expect(parse('', true).view).toBe('day')
    expect(parse('view=month', true).view).toBe('month')
  })

  it('讀出各種面板', () => {
    expect(parse('panel=day&pday=2026-12-20').panel).toEqual({ mode: 'day', date: '2026-12-20' })
    expect(parse('panel=slot&pday=2026-12-20&slot=s-1').panel).toEqual({ mode: 'slot', date: '2026-12-20', slotId: 's-1' })
    expect(parse('panel=new&pday=2026-12-20&start=09:00&end=10:30').panel).toEqual({ mode: 'new', date: '2026-12-20', startTime: '09:00', endTime: '10:30' })
    expect(parse('panel=batch&pday=2026-12-20').panel).toEqual({ mode: 'batch', date: '2026-12-20' })
    expect(parse('panel=copy&pday=2026-12-10').panel).toEqual({ mode: 'copy', date: '2026-12-10' })
    expect(parse('panel=copy&pday=2026-12-10&slot=a,b').panel).toEqual({ mode: 'copy', date: '2026-12-10', slotIds: ['a', 'b'] })
    expect(parse('panel=schedule&pday=2026-12-10').panel).toEqual({ mode: 'schedule', date: '2026-12-10' })
    expect(parse('panel=schedule&pday=2026-12-10&schedule=n-1').panel).toEqual({ mode: 'schedule', date: '2026-12-10', scheduleId: 'n-1' })
  })

  it('新增內部行程的預填時間：可只帶開始；無效的時間不帶入；修改既有行程時不讀', () => {
    expect(parse('panel=schedule&pday=2026-12-20&start=09:30').panel).toEqual({ mode: 'schedule', date: '2026-12-20', startTime: '09:30' })
    expect(parse('panel=schedule&pday=2026-12-20&start=09:30&end=11:00').panel).toEqual({
      mode: 'schedule',
      date: '2026-12-20',
      startTime: '09:30',
      endTime: '11:00',
    })
    // 行程可以在過去的日期（不像新增時段改成今天）
    expect(parse('panel=schedule&pday=2026-12-01&start=09:30').panel).toEqual({ mode: 'schedule', date: '2026-12-01', startTime: '09:30' })
    // 開始格式錯誤：起訖都不帶入
    expect(parse('panel=schedule&pday=2026-12-20&start=9:30&end=11:00').panel).toEqual({ mode: 'schedule', date: '2026-12-20' })
    expect(parse('panel=schedule&pday=2026-12-20&start=24:00').panel).toEqual({ mode: 'schedule', date: '2026-12-20' })
    // 只有結束沒有開始：不帶入
    expect(parse('panel=schedule&pday=2026-12-20&end=11:00').panel).toEqual({ mode: 'schedule', date: '2026-12-20' })
    // 結束格式錯誤或不晚於開始：只丟掉結束
    expect(parse('panel=schedule&pday=2026-12-20&start=09:30&end=25:00').panel).toEqual({ mode: 'schedule', date: '2026-12-20', startTime: '09:30' })
    expect(parse('panel=schedule&pday=2026-12-20&start=09:30&end=09:30').panel).toEqual({ mode: 'schedule', date: '2026-12-20', startTime: '09:30' })
    expect(parse('panel=schedule&pday=2026-12-20&start=09:30&end=08:00').panel).toEqual({ mode: 'schedule', date: '2026-12-20', startTime: '09:30' })
    // 既有行程的時間以行程本身為準
    expect(parse('panel=schedule&pday=2026-12-20&schedule=n-1&start=09:30&end=11:00').panel).toEqual({
      mode: 'schedule',
      date: '2026-12-20',
      scheduleId: 'n-1',
    })
  })

  it('無效的值改用預設：不存在的日期、未知的面板與檢視、缺少時段 id', () => {
    expect(parse('view=calendar&date=2026-02-30')).toMatchObject({ view: 'month', cursor: TODAY })
    expect(parse('panel=day&pday=2026-02-30').panel).toEqual({ mode: 'day', date: TODAY })
    expect(parse('panel=whatever').panel).toEqual({ mode: 'none' })
    expect(parse('panel=slot&pday=2026-12-20').panel).toEqual({ mode: 'none' })
    // 結束不晚於開始、格式錯誤的時間不帶入
    expect(parse('panel=new&pday=2026-12-20&start=10:00&end=09:00').panel).toEqual({ mode: 'new', date: '2026-12-20' })
    expect(parse('panel=new&pday=2026-12-20&start=9:00&end=25:00').panel).toEqual({ mode: 'new', date: '2026-12-20' })
  })

  it('新增時段與快速排一天不能在過去的日期：改成今天', () => {
    expect(parse('panel=new&pday=2026-12-01').panel).toEqual({ mode: 'new', date: TODAY })
    expect(parse('panel=batch&pday=2026-12-01').panel).toEqual({ mode: 'batch', date: TODAY })
    // 查看、複製過去的日期可以
    expect(parse('panel=day&pday=2026-12-01').panel).toEqual({ mode: 'day', date: '2026-12-01' })
  })

  it('只有時段 id（從 /admin/slots/:id 轉來）：date 留空，由工作區取得時段後補上', () => {
    expect(parse('panel=slot&slot=s-9').panel).toEqual({ mode: 'slot', date: '', slotId: 's-9' })
  })

  it('舊版網址：?day= 選取那天、?month= 顯示那個月（本月時停在今天）、?view=list&serviceId= 篩選服務', () => {
    expect(parse('day=2026-11-03&month=2026-11')).toMatchObject({ cursor: '2026-11-03', panel: { mode: 'day', date: '2026-11-03' } })
    expect(parse('month=2027-01').cursor).toBe('2027-01-01')
    expect(parse('month=2026-12').cursor).toBe(TODAY)
    expect(parse('view=list&serviceId=svc-1')).toMatchObject({ view: 'list', serviceId: 'svc-1' })
    expect(parse('view=list&from=2027-02-01&to=2027-02-28').cursor).toBe('2027-02-01')
  })
})

describe('applyWorkspacePatch（畫面 → 網址）', () => {
  it('寫入面板時清掉上一個面板的參數；今天省略 date', () => {
    const search = apply('view=week&panel=slot&pday=2026-12-20&slot=s-1', { panel: { mode: 'new', date: '2026-12-21', startTime: '09:00', endTime: '10:00' }, cursor: TODAY })
    expect(search).toBe('view=week&panel=new&pday=2026-12-21&start=09%3A00&end=10%3A00')
    expect(apply('date=2026-12-01', { cursor: '2027-01-05' })).toBe('date=2027-01-05')
  })

  it('面板 none 刪掉全部面板參數；服務篩選 null 刪掉 serviceId', () => {
    expect(apply('panel=day&pday=2026-12-20&serviceId=svc-1', { panel: { mode: 'none' }, serviceId: null })).toBe('')
  })

  it('複製多個時段以逗號分隔；內部行程帶 id', () => {
    expect(apply('', { panel: { mode: 'copy', date: '2026-12-10', slotIds: ['a', 'b'] } })).toBe('panel=copy&pday=2026-12-10&slot=a%2Cb')
    expect(apply('', { panel: { mode: 'schedule', date: '2026-12-10', scheduleId: 'n-1' } })).toBe('panel=schedule&pday=2026-12-10&schedule=n-1')
  })

  it('新增內部行程寫入預填時間；修改既有行程不寫；換面板時清掉舊的起訖', () => {
    expect(apply('', { panel: { mode: 'schedule', date: '2026-12-10', startTime: '09:30' } })).toBe('panel=schedule&pday=2026-12-10&start=09%3A30')
    expect(apply('', { panel: { mode: 'schedule', date: '2026-12-10', startTime: '09:30', endTime: '11:00' } })).toBe(
      'panel=schedule&pday=2026-12-10&start=09%3A30&end=11%3A00',
    )
    expect(apply('', { panel: { mode: 'schedule', date: '2026-12-10', scheduleId: 'n-1', startTime: '09:30', endTime: '11:00' } })).toBe(
      'panel=schedule&pday=2026-12-10&schedule=n-1',
    )
    // 沒有開始只有結束：不寫
    expect(apply('', { panel: { mode: 'schedule', date: '2026-12-10', endTime: '11:00' } })).toBe('panel=schedule&pday=2026-12-10')
    // 從帶時間的新增時段換到不帶時間的內部行程（月檢視）
    expect(apply('panel=new&pday=2026-12-10&start=09%3A00&end=10%3A00', { panel: { mode: 'schedule', date: '2026-12-10' } })).toBe(
      'panel=schedule&pday=2026-12-10',
    )
    // 從帶時間的新增行程換到既有行程
    expect(apply('panel=schedule&pday=2026-12-10&start=09%3A30', { panel: { mode: 'schedule', date: '2026-12-10', scheduleId: 'n-1' } })).toBe(
      'panel=schedule&pday=2026-12-10&schedule=n-1',
    )
  })

  it('寫入後再讀回來得到同樣的面板', () => {
    const panels: PanelState[] = [
      { mode: 'day', date: '2026-12-20' },
      { mode: 'slot', date: '2026-12-20', slotId: 's-1' },
      { mode: 'new', date: '2026-12-20', startTime: '13:00', endTime: '14:00' },
      { mode: 'batch', date: '2026-12-20' },
      { mode: 'copy', date: '2026-12-20', slotIds: ['x'] },
      { mode: 'schedule', date: '2026-12-20', scheduleId: 'n-1' },
      { mode: 'schedule', date: '2026-12-20' },
      { mode: 'schedule', date: '2026-12-20', startTime: '09:30' },
      { mode: 'schedule', date: '2026-12-20', startTime: '09:30', endTime: '11:00' },
    ]
    for (const panel of panels) expect(parse(apply('', { panel })).panel).toEqual(panel)
  })

  it('舊版參數第一次變更時改寫成新參數，原本選的日期與月份不會不見', () => {
    expect(apply('day=2026-11-03&month=2026-11', { view: 'week' })).toBe('view=week&date=2026-11-03&panel=day&pday=2026-11-03')
    expect(apply('view=calendar&month=2027-01', { serviceId: 'svc-1' })).toBe('date=2027-01-01&serviceId=svc-1')
    // 同時指定面板時以變更為準
    expect(apply('day=2026-11-03', { panel: { mode: 'none' } })).toBe('date=2026-11-03')
  })
})

describe('日曆範圍與切換', () => {
  it('每週從週日開始', () => {
    expect(startOfWeek('2026-12-16')).toBe('2026-12-13')
    expect(startOfWeek('2026-12-13')).toBe('2026-12-13')
    expect(weekDays('2026-12-31')).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  })

  it('取得資料的範圍：月曆含前後月補齊的格子，列表只取這個月', () => {
    expect(visibleRange('month', TODAY)).toEqual({ from: '2026-11-29', to: '2027-01-02' })
    expect(visibleRange('week', TODAY)).toEqual({ from: '2026-12-13', to: '2026-12-19' })
    expect(visibleRange('day', TODAY)).toEqual({ from: TODAY, to: TODAY })
    expect(visibleRange('list', TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(visibleRange('list', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('‹ ›：月一次一個月（回到本月停在今天）、週 7 天、日 1 天', () => {
    expect(shiftCursor('month', TODAY, 1, TODAY)).toBe('2027-01-01')
    expect(shiftCursor('month', '2027-01-01', -1, TODAY)).toBe(TODAY)
    expect(shiftCursor('list', '2026-12-31', -1, TODAY)).toBe('2026-11-01')
    expect(shiftCursor('week', TODAY, -1, TODAY)).toBe('2026-12-09')
    expect(shiftCursor('day', '2026-12-31', 1, TODAY)).toBe('2027-01-01')
  })

  it('打開某天的面板時，看不到那天才移動日曆', () => {
    expect(ensureVisible('month', TODAY, '2026-12-30')).toBe(TODAY)
    expect(ensureVisible('month', TODAY, '2027-01-02')).toBe('2027-01-02')
    expect(ensureVisible('week', TODAY, '2026-12-19')).toBe(TODAY)
    expect(ensureVisible('week', TODAY, '2026-12-20')).toBe('2026-12-20')
    expect(ensureVisible('day', TODAY, '2026-12-17')).toBe('2026-12-17')
    expect(ensureVisible('day', TODAY, '')).toBe(TODAY)
  })

  it('工具列標題與前後按鈕的名稱', () => {
    expect(rangeTitle('month', TODAY)).toBe('2026 年 12 月')
    expect(rangeTitle('list', TODAY)).toBe('2026 年 12 月')
    expect(rangeTitle('day', TODAY)).toBe('2026 年 12 月 16 日（三）')
    expect(rangeTitle('week', TODAY)).toBe('2026 年 12 月 13–19 日')
    expect(rangeTitle('week', '2026-11-30')).toBe('2026 年 11 月 29 日 – 12 月 5 日')
    expect(rangeTitle('week', '2026-12-31')).toBe('2026 年 12 月 27 日 – 2027 年 1 月 2 日')
    // 手機的短標題不會折行
    expect(rangeTitleShort('month', TODAY)).toBe('2026 年 12 月')
    expect(rangeTitleShort('day', TODAY)).toBe('12/16（三）')
    expect(rangeTitleShort('week', TODAY)).toBe('12/13–19')
    expect(rangeTitleShort('week', '2026-12-31')).toBe('12/27–1/2')
    expect(navLabels('month')).toEqual({ prev: '上個月', next: '下個月' })
    expect(navLabels('week')).toEqual({ prev: '上一週', next: '下一週' })
    expect(navLabels('day')).toEqual({ prev: '前一天', next: '後一天' })
    expect(shortDay('2026-12-17')).toBe('12/17（四）')
  })
})

describe('panelIdentity（換面板時才詢問未儲存、清預覽、移焦點）', () => {
  it('新增中的表單只改日期或時間時身分不變', () => {
    expect(panelIdentity({ mode: 'new', date: '2026-12-17' })).toBe(panelIdentity({ mode: 'new', date: '2026-12-18', startTime: '09:00', endTime: '10:00' }))
    expect(panelIdentity({ mode: 'batch', date: '2026-12-17' })).toBe(panelIdentity({ mode: 'batch', date: '2026-12-18' }))
    expect(panelIdentity({ mode: 'schedule', date: '2026-12-17' })).toBe(panelIdentity({ mode: 'schedule', date: '2026-12-18' }))
    // 新增內部行程只改預填時間（例如在週檢視點兩下別的時間）：同一個表單，面板自己同步時間
    expect(panelIdentity({ mode: 'schedule', date: '2026-12-17' })).toBe(panelIdentity({ mode: 'schedule', date: '2026-12-17', startTime: '09:00' }))
    expect(panelIdentity({ mode: 'schedule', date: '2026-12-17', startTime: '09:00' })).toBe(
      panelIdentity({ mode: 'schedule', date: '2026-12-18', startTime: '14:00', endTime: '15:00' }),
    )
  })

  it('不同的日期清單、時段、行程、複製來源是不同的面板', () => {
    expect(panelIdentity({ mode: 'day', date: '2026-12-17' })).not.toBe(panelIdentity({ mode: 'day', date: '2026-12-18' }))
    expect(panelIdentity({ mode: 'slot', date: '2026-12-17', slotId: 'a' })).not.toBe(panelIdentity({ mode: 'slot', date: '2026-12-17', slotId: 'b' }))
    expect(panelIdentity({ mode: 'schedule', date: '2026-12-17', scheduleId: 'a' })).not.toBe(panelIdentity({ mode: 'schedule', date: '2026-12-17' }))
    expect(panelIdentity({ mode: 'copy', date: '2026-12-17' })).not.toBe(panelIdentity({ mode: 'copy', date: '2026-12-18' }))
  })
})

describe('isWorkspaceNavigation', () => {
  it('只有工作區自己的 push／replace 才不攔；上一頁／下一頁一律要檢查', () => {
    expect(isWorkspaceNavigation({ slotWorkspace: true }, 'REPLACE')).toBe(true)
    expect(isWorkspaceNavigation({ slotWorkspace: true }, 'POP')).toBe(false)
    expect(isWorkspaceNavigation(null, 'PUSH')).toBe(false)
    expect(isWorkspaceNavigation({ other: true }, 'PUSH')).toBe(false)
  })
})
