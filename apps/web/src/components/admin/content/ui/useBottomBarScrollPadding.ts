import { useEffect, type RefObject } from 'react'

/**
 * 手機版編輯頁底部的固定儲存列會蓋住用 Tab 移入的欄位（WCAG 2.4.11）。
 * - 掛載期間把 html 的 scroll-padding-bottom 設為固定列高度，瀏覽器把焦點元素捲入畫面時會停在固定列上方；
 * - 長文編輯區（contenteditable）取得焦點時瀏覽器只確認游標在視窗內、不套用 scroll-padding，
 *   所以焦點移入後再檢查一次：仍被固定列遮住就捲到固定列上方。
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

    let frame = 0
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement) || bar.contains(target) || !bar.offsetHeight) return
      cancelAnimationFrame(frame)
      // 等瀏覽器自己的捲動完成後再判斷
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== target) return
        const barTop = bar.getBoundingClientRect().top
        const rect = target.getBoundingClientRect()
        const visible = Math.min(rect.bottom, barTop) - Math.max(rect.top, 0)
        if (visible < Math.min(rect.height, 24)) target.scrollIntoView({ block: 'nearest' })
      })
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
