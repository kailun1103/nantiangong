import { vi } from 'vitest'

/*
 * happy-dom 沒有排版，與瀏覽器有兩個會影響焦點測試的差異，這裡補上瀏覽器的行為：
 * 1. getClientRects() 一律是空的：元件會把所有元素都當成「不在畫面上」。
 *    對話框關閉後要判斷觸發按鈕是否仍顯示（ConfirmDialog 以 getClientRects 判斷）。
 * 2. 關閉中的 <dialog>（display: none）內的元素在瀏覽器無法取得焦點，happy-dom 卻可以。
 *    React 先執行子元件的 effect（對話框內容聚焦）再執行父元件的 effect（showModal 並記錄觸發元素），
 *    happy-dom 會因此把對話框內的按鈕記成「觸發元素」，關閉後焦點無法回到原按鈕。
 * 以 vi.restoreAllMocks() 還原。
 */
export function emulateBrowserFocus(): void {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    const visible = this.isConnected && this.closest('[hidden], dialog:not([open])') === null
    const rects = visible ? [new DOMRect(0, 0, 100, 20)] : []
    return Object.assign(rects, { item: (index: number) => rects[index] ?? null }) as unknown as DOMRectList
  })
  const focus = HTMLElement.prototype.focus
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
    if (this.closest('dialog:not([open])')) return
    focus.call(this, options)
  })
}
