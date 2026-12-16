import type { QuickAddKind } from './types'

/*
 * 「新增」選單：這一天面板的「新增 ▾」與日曆上點兩下（觸控長按）的快速新增選單共用，
 * 兩個選單的項目、順序與樣式一致。
 */

export const ADD_MENU_ITEMS: ReadonlyArray<{ kind: QuickAddKind; label: string }> = [
  { kind: 'slot', label: '一個時段' },
  { kind: 'batch', label: '快速排一天' },
  { kind: 'schedule', label: '內部行程' },
]

/** 選單外框 */
export const MENU_CLASS = 'flex flex-col border border-line-strong bg-white py-1 shadow-[0_6px_18px_rgb(0_0_0/0.1)]'

/** 選單項目 */
export const MENU_ITEM_CLASS = 'px-3.5 py-2 text-left text-[0.9375rem] hover:bg-paper-2 focus-visible:bg-paper-2 focus-visible:outline-none'
