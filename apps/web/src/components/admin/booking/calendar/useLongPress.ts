import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

/*
 * 觸控長按（手機、平板上代替滑鼠的「點兩下」）：手指按住不動 LONG_PRESS_MS 就執行。
 * - 只處理觸控（pointerType 'touch'）；滑鼠與觸控筆照常；
 * - 手指移動超過 MOVE_TOLERANCE（多半是在捲動）、放開、系統取消或第二根手指按下時都不算；
 * - 系統先送出 contextmenu（Android 的長按）時直接當成長按成立，並取消系統選單；
 * - 長按成立後，放開手指接著的 click 不再傳給格子裡的元素，點一下的動作不會跟著執行。
 */

/** 按住多久算長按（毫秒） */
export const LONG_PRESS_MS = 500
/** 手指移動超過這個距離（px）就取消 */
const MOVE_TOLERANCE = 10
/** 長按成立、放開手指後，這段時間內的 click 視為長按的一部分（之後就不再攔） */
const CLICK_GRACE_MS = 1000

export interface LongPressPoint {
  /** 手指按下時的視窗座標 */
  x: number
  y: number
}

/** 按下時決定長按要做什麼；回傳 null 表示這裡不能長按（例如按在時段上、過去的日期） */
export type LongPressResolver = (event: PointerEvent<HTMLElement>) => ((point: LongPressPoint) => void) | null

interface Pending {
  pointerId: number
  point: LongPressPoint
  fire: (point: LongPressPoint) => void
}

/**
 * 回傳 bind(resolve)：把結果展開到要長按的元素上（onPointerDown、onClickCapture、onContextMenu）。
 * 同一個檢視的所有格子共用一個；同時只會有一個長按。
 */
export function useLongPress() {
  const pending = useRef<Pending | null>(null)
  /** 長按已成立：攔下接著的 click 與 contextmenu */
  const fired = useRef(false)
  const pressTimer = useRef<number | undefined>(undefined)
  const graceTimer = useRef<number | undefined>(undefined)
  const detach = useRef<(() => void) | null>(null)

  /** 停止追蹤手指（計時、移動、放開） */
  function stopWatching() {
    window.clearTimeout(pressTimer.current)
    pending.current = null
    detach.current?.()
    detach.current = null
  }

  function reset() {
    stopWatching()
    window.clearTimeout(graceTimer.current)
    fired.current = false
  }

  // 卸載時停止計時與追蹤
  useEffect(
    () => () => {
      window.clearTimeout(pressTimer.current)
      window.clearTimeout(graceTimer.current)
      detach.current?.()
    },
    [],
  )

  function trigger() {
    const press = pending.current
    if (!press) return
    window.clearTimeout(pressTimer.current)
    pending.current = null
    fired.current = true
    press.fire(press.point)
  }

  function onPointerDown(event: PointerEvent<HTMLElement>, resolve: LongPressResolver) {
    // 第二根手指（例如兩指縮放）：取消，不另外開始
    const another = pending.current !== null
    reset()
    if (another || event.pointerType !== 'touch') return
    const fire = resolve(event)
    if (!fire) return
    const { pointerId, clientX: x, clientY: y } = event
    pending.current = { pointerId, point: { x, y }, fire }

    function onMove(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointerId || !pending.current) return
      if (Math.hypot(e.clientX - x, e.clientY - y) > MOVE_TOLERANCE) stopWatching()
    }
    function onEnd(e: globalThis.PointerEvent) {
      if (e.pointerId !== pointerId) return
      stopWatching()
      // 放開後不久仍沒有 click（多數瀏覽器長按後不送 click）：不再攔，之後用鍵盤按格子裡的按鈕照常
      if (!fired.current) return
      graceTimer.current = window.setTimeout(() => {
        fired.current = false
      }, CLICK_GRACE_MS)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    detach.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    }
    pressTimer.current = window.setTimeout(trigger, LONG_PRESS_MS)
  }

  function onClickCapture(event: MouseEvent<HTMLElement>) {
    if (!fired.current) return
    // 長按後放開的 click：不讓格子或格子裡的按鈕再當成點一下
    event.preventDefault()
    event.stopPropagation()
    reset()
  }

  function onContextMenu(event: MouseEvent<HTMLElement>) {
    if (pending.current) {
      event.preventDefault()
      trigger()
    } else if (fired.current) {
      event.preventDefault()
    }
  }

  return function bind(resolve: LongPressResolver) {
    return {
      onPointerDown: (event: PointerEvent<HTMLElement>) => onPointerDown(event, resolve),
      onClickCapture,
      onContextMenu,
    }
  }
}
