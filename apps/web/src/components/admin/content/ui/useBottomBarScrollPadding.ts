import { useEffect, type RefObject } from 'react'

/** 在對話框裡，或本身、祖先是 fixed（例如提示訊息）：不隨頁面捲動，捲頁面也沒用 */
function inFixedLayer(element: HTMLElement): boolean {
  if (element.closest('dialog')) return true
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (getComputedStyle(current).position === 'fixed') return true
  }
  return false
}

/**
 * 在「已經黏住」的 sticky 區塊裡（例如捲動長文時貼在頂列下方的編輯器工具列）：
 * 位置是版面設計好的，捲動頁面也不會讓它移動，只會讓底下的內容白白跳一段，所以不修正。
 * 還沒黏住（跟著內容捲動、例如一半在頂列下面）時照常修正。
 */
function inStuckSticky(element: HTMLElement, scope: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current && current !== scope; current = current.parentElement) {
    const style = getComputedStyle(current)
    if (style.position !== 'sticky') continue
    const top = Number.parseFloat(style.top)
    if (Number.isFinite(top) && Math.abs(current.getBoundingClientRect().top - top) < 1) return true
  }
  return false
}

/** 比可視範圍還高的元素至少要露出的高度 */
const MIN_VISIBLE = 24
/** 焦點移入後最多修正捲動幾次 */
const MAX_PASSES = 3

/** 焦點外框（outline 加上往外的 offset）超出元素的寬度 */
function focusRingWidth(element: HTMLElement): number {
  const style = getComputedStyle(element)
  if (style.outlineStyle === 'none') return 0
  return (Number.parseFloat(style.outlineWidth) || 0) + Math.max(0, Number.parseFloat(style.outlineOffset) || 0)
}

/**
 * 手機版編輯頁底部的固定儲存列會蓋住用 Tab 移入或點選的欄位（WCAG 2.4.11 焦點不被遮住）。
 * - 掛載期間把 html 的 scroll-padding-bottom 設為固定列高度＋間距，瀏覽器把焦點元素捲入畫面時會停在固定列上方；
 * - 瀏覽器不一定會把整個欄位捲出來：長文編輯區（contenteditable）只確認游標在視窗內，
 *   點選一半被蓋住的欄位也不會捲動。所以焦點移入後再檢查一次（含焦點外框）：
 *   欄位放得下時，被固定列蓋住就往下捲到固定列上方、跑到頂部可視範圍（html 的 scroll-padding-top，
 *   後台手機頂列見 index.css）之外就往上捲；比可視範圍還高的欄位只確保露出一段。
 * 固定列隱藏（桌面寬度，高度為 0）時不加內距也不調整。卸載時還原。
 */
export function useBottomBarScrollPadding(barRef: RefObject<HTMLElement | null>, gap = 12) {
  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const root = document.documentElement
    const apply = () => {
      const height = bar.offsetHeight
      root.style.scrollPaddingBottom = height ? `${height + gap}px` : ''
    }
    apply()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply)
    observer?.observe(bar)

    /** 讓 target（含焦點外框）完整落在頂部可視範圍與固定列之間需要捲動的距離；不必捲動時為 0 */
    const scrollNeeded = (target: HTMLElement): number => {
      const ring = focusRingWidth(target)
      const rect = target.getBoundingClientRect()
      const top = rect.top - ring
      const bottom = rect.bottom + ring
      const visibleTop = Number.parseFloat(getComputedStyle(root).scrollPaddingTop) || 0
      const visibleBottom = bar.getBoundingClientRect().top - gap
      if (bottom - top > visibleBottom - visibleTop) {
        // 放不下：還露出一段（至少 24px）就不動，避免把正在編輯的游標捲走；幾乎看不到時才捲出上緣（在下方）或下緣（在上方）
        const visible = Math.min(bottom, visibleBottom) - Math.max(top, visibleTop)
        if (visible >= MIN_VISIBLE) return 0
        return top >= visibleBottom - MIN_VISIBLE ? top - visibleTop : bottom - visibleBottom
      }
      if (bottom > visibleBottom) return bottom - visibleBottom
      if (top < visibleTop) return top - visibleTop
      return 0
    }

    // 只處理主要內容區裡的焦點；頂列、選單等外框不隨內容捲動
    const scope = bar.closest('main') ?? document.body
    let frame = 0
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement) || !scope.contains(target) || bar.contains(target) || !bar.offsetHeight || inFixedLayer(target)) return
      cancelAnimationFrame(frame)
      // 等瀏覽器自己的焦點捲動完成後再判斷。黏在頂端的元素（例如長文編輯區的 sticky 工具列）捲動後不一定跟著移動同樣距離，
      // 所以捲完下一個畫格再量一次，最多修正 MAX_PASSES 次；已經黏住的就不動（見 inStuckSticky）
      const check = (pass: number) => {
        frame = requestAnimationFrame(() => {
          if (document.activeElement !== target || inStuckSticky(target, scope)) return
          const delta = scrollNeeded(target)
          if (Math.abs(delta) < 1) return
          window.scrollBy({ top: delta, behavior: 'instant' })
          if (pass < MAX_PASSES) check(pass + 1)
        })
      }
      check(1)
    }
    document.addEventListener('focusin', onFocusIn)

    return () => {
      observer?.disconnect()
      cancelAnimationFrame(frame)
      document.removeEventListener('focusin', onFocusIn)
      root.style.scrollPaddingBottom = ''
    }
  }, [barRef, gap])
}
