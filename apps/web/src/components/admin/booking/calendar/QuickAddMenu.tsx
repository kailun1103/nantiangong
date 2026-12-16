import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { ADD_MENU_ITEMS, MENU_CLASS, MENU_ITEM_CLASS } from './addMenu'
import { formatMonthDay } from './daySummary'
import type { QuickAddKind, QuickAddRequest } from './types'

/*
 * 快速新增選單：在日曆上點兩下（觸控：長按）時貼著游標出現，選要新增什麼（與這一天面板的「新增 ▾」相同）。
 * - 開啟時聚焦第一項；↑↓、Home、End 移動，Enter／空白鍵選擇；
 * - Esc、Tab、點選單以外的地方、捲動或改變視窗大小都會關閉；
 * - Esc 只關選單，不讓工作區把面板也關掉。
 */

/** 選單與視窗邊緣至少留的距離（px） */
const EDGE = 8

interface Props {
  request: QuickAddRequest
  onChoose(kind: QuickAddKind): void
  /** 關閉選單、不新增。restoreFocus：焦點原本在選單裡（Esc、Tab、捲動），由工作區把焦點放回日曆 */
  onClose(restoreFocus: boolean): void
}

/** 放得下就放在 at，不然往前翻（左／上），最後限制在視窗內 */
function place(at: number, size: number, view: number): number {
  const start = at + size + EDGE > view ? at - size : at
  return Math.max(EDGE, Math.min(start, view - size - EDGE))
}

/** 「12 月 23 日（三） 09:30」（月檢視沒有時間） */
function quickAddWhen({ date, startTime }: QuickAddRequest): string {
  return startTime ? `${formatMonthDay(date)} ${startTime}` : formatMonthDay(date)
}

export function QuickAddMenu({ request, onChoose, onClose }: Props) {
  const { x, y } = request
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  const when = quickAddWhen(request)

  // 貼著游標出現；靠近右邊或下面時改往左、往上開，整個選單都在畫面內（畫出來之前就定位，不會閃）
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const viewWidth = document.documentElement.clientWidth || window.innerWidth
    const viewHeight = document.documentElement.clientHeight || window.innerHeight
    el.style.left = `${place(x, width, viewWidth)}px`
    el.style.top = `${place(y, height, viewHeight)}px`
  }, [x, y])

  // 聚焦第一項；點選單以外的地方、捲動、改變視窗大小時關閉（選單不會跟著日曆移動）
  useEffect(() => {
    const menu = ref.current
    menu?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
    const holdsFocus = () => Boolean(menu?.contains(document.activeElement))
    function onPointerDown(event: PointerEvent) {
      if (!menu?.contains(event.target as Node)) onCloseRef.current(false)
    }
    function onMove() {
      onCloseRef.current(holdsFocus())
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      // 只關選單：工作區的 Esc（關閉面板）會略過已處理的事件
      event.preventDefault()
      event.stopPropagation()
      onClose(true)
      return
    }
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    let next = -1
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    else if (event.key === 'ArrowUp') next = index <= 0 ? items.length - 1 : index - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    if (next === -1) return
    event.preventDefault()
    items[next]?.focus()
  }

  return (
    <div ref={ref} data-quick-add="" onKeyDown={onKeyDown} className={`fixed z-[60] w-max min-w-44 ${MENU_CLASS}`}>
      {/* 讀屏從選單名稱得知日期與時間，這行只給眼睛看 */}
      <p aria-hidden="true" className="mb-1 border-b border-line px-3.5 pt-1 pb-1.5 text-[0.8125rem] whitespace-nowrap text-ink-muted tabular-nums">
        在 {when} 新增
      </p>
      <div role="menu" aria-label={`在 ${when} 新增`} className="flex flex-col">
        {ADD_MENU_ITEMS.map(({ kind, label }) => (
          <button key={kind} type="button" role="menuitem" onClick={() => onChoose(kind)} className={MENU_ITEM_CLASS}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
