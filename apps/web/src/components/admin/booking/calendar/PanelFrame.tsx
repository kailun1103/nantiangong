import { useEffect, useRef, useState, type ReactNode } from 'react'

/*
 * 右側編輯區的外框（內容由各面板自己畫，包含返回、關閉與標題列）：
 * - 桌面（≥1024px）：日曆右邊固定寬度的一欄，捲動頁面時黏在畫面上，內容太長時在欄內捲動；
 * - 窄螢幕：從畫面下方滑出。複製與快速排一天時先只占下半部（上半部的日曆看得到、點得到），
 *   上方的把手點一下或往上滑可以拉滿，往下滑可以縮小；其他面板開啟時是拉滿的，把手可以收合。
 * 面板換成別的內容時（panelKey 改變），焦點移到面板的標題（h2），除非使用者正在操作工具列。
 */

interface Props {
  /** 有面板內容（窄螢幕沒有時下方編輯區收起） */
  open: boolean
  /** 面板身分；改變時把焦點移到新面板的標題 */
  panelKey: string
  /** 複製、快速排一天：窄螢幕先只占下半部，方便點日曆 */
  half?: boolean
  /** 窄螢幕：沒有面板時編輯區不可操作（inert） */
  desktop: boolean
  children: ReactNode
}

/** 焦點在這些區域時，面板改變不搶焦點（例如在工具列切換日期） */
const KEEP_FOCUS_SELECTOR = '[data-workspace-toolbar]'
/** 面板內容（標題）可能等資料載入後才出現：最多等這麼久 */
const HEADING_WAIT_MS = 3000
/** 把手上下滑動超過這個距離（px）才算拖拉 */
const SWIPE_PX = 30

type SheetSize = 'collapsed' | 'half' | 'full'

const SHEET_HEIGHT: Record<SheetSize, string> = {
  collapsed: 'max-h-[3.25rem] overflow-hidden',
  half: 'max-h-[45vh]',
  full: 'max-h-[78vh]',
}
/** 頁面底部留的空間，日曆最後幾列才捲得上來 */
const SPACER_HEIGHT: Record<SheetSize, string> = {
  collapsed: 'h-16',
  half: 'h-[45vh]',
  full: 'h-[52vh]',
}

function focusHeading(container: HTMLElement): boolean {
  const heading = container.querySelector<HTMLElement>('h2')
  if (!heading) return false
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1
  heading.focus({ preventScroll: true })
  return true
}

export function PanelFrame({ open, panelKey, half = false, desktop, children }: Props) {
  const asideRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  /** 打開面板的元素（例如日曆上的日期）；窄螢幕收起編輯區時焦點回到這裡，不掉到頁面最前面 */
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(open)
  // 使用者動過鍵盤或滑鼠之後才搬移焦點：載入頁面（含桌面預設顯示今天）時不搶焦點
  const interacted = useRef(false)
  const defaultSize: SheetSize = half ? 'half' : 'full'
  const [size, setSize] = useState<SheetSize>(defaultSize)
  const [sizeKey, setSizeKey] = useState(panelKey)
  const dragStart = useRef<number | null>(null)
  const swiped = useRef(false)

  // 換面板時回到該面板的預設高度
  if (sizeKey !== panelKey) {
    setSizeKey(panelKey)
    setSize(defaultSize)
  }

  /** 點把手：半高 ⇄ 全高（複製、快速排一天），全高 ⇄ 收合（其他） */
  const toggled: SheetSize = size === 'collapsed' ? defaultSize : size === 'half' ? 'full' : half ? 'half' : 'collapsed'
  const bigger: SheetSize = size === 'collapsed' ? defaultSize : 'full'
  const smaller: SheetSize = size === 'full' ? (half ? 'half' : 'collapsed') : 'collapsed'
  const handleLabel = toggled === 'collapsed' ? '收合編輯區' : toggled === 'half' ? '縮小編輯區' : '展開編輯區'

  useEffect(() => {
    const mark = () => {
      interacted.current = true
    }
    document.addEventListener('pointerdown', mark, true)
    document.addEventListener('keydown', mark, true)
    return () => {
      document.removeEventListener('pointerdown', mark, true)
      document.removeEventListener('keydown', mark, true)
    }
  }, [])

  useEffect(() => {
    const body = bodyRef.current
    if (!body || !open) return
    const before = document.activeElement
    if (before instanceof HTMLElement && before !== document.body && !asideRef.current?.contains(before)) returnFocusRef.current = before
    if (!interacted.current) return
    if (before instanceof Element && before.closest(KEEP_FOCUS_SELECTOR)) return
    if (focusHeading(body)) return
    // 標題還沒出現（面板在載入資料）：出現時若焦點沒被移走再移過去
    const observer = new MutationObserver(() => {
      const active = document.activeElement
      if (active !== before && active !== document.body) {
        observer.disconnect()
        return
      }
      if (focusHeading(body)) observer.disconnect()
    })
    observer.observe(body, { childList: true, subtree: true })
    const timer = window.setTimeout(() => observer.disconnect(), HEADING_WAIT_MS)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [panelKey, open])

  // 窄螢幕收起編輯區（×、Esc）：焦點原本在編輯區裡，編輯區變成不可操作後焦點會掉到頁面最前面，改回到打開它的元素
  useEffect(() => {
    const was = wasOpen.current
    wasOpen.current = open
    if (open || !was || desktop) return
    const active = document.activeElement
    const lost = !active || active === document.body || Boolean(asideRef.current?.contains(active))
    const target = returnFocusRef.current
    if (lost && target && target.isConnected && !target.matches(':disabled')) target.focus({ preventScroll: true })
  }, [open, desktop])

  const hiddenOnMobile = !open
  return (
    <>
      <aside
        ref={asideRef}
        aria-label="時段編輯區"
        inert={!desktop && hiddenOnMobile}
        className={[
          // 窄螢幕：下方滑出
          'fixed inset-x-0 bottom-0 z-30 overflow-y-auto overscroll-contain border-t-2 border-ink bg-white shadow-[0_-8px_28px_rgb(0_0_0/0.16)] transition-transform duration-200 ease-out motion-reduce:transition-none',
          SHEET_HEIGHT[size],
          hiddenOnMobile ? 'translate-y-[105%]' : 'translate-y-0',
          // 桌面：右側一欄，黏在畫面上
          'lg:sticky lg:top-4 lg:bottom-auto lg:z-auto lg:max-h-[calc(100dvh-2rem)] lg:translate-y-0 lg:overflow-y-auto lg:border lg:border-line lg:shadow-none lg:transition-none',
          hiddenOnMobile ? 'lg:invisible' : '',
        ].join(' ')}
      >
        <button
          type="button"
          onPointerDown={(e) => {
            dragStart.current = e.clientY
            swiped.current = false
          }}
          onPointerUp={(e) => {
            const start = dragStart.current
            dragStart.current = null
            if (start === null || Math.abs(e.clientY - start) < SWIPE_PX) return
            swiped.current = true
            setSize(e.clientY < start ? bigger : smaller)
          }}
          onClick={() => {
            // 剛拖拉過就不再當成點一下
            if (swiped.current) {
              swiped.current = false
              return
            }
            setSize(toggled)
          }}
          aria-expanded={size !== 'collapsed'}
          className="sticky top-0 z-10 flex h-7 w-full touch-none items-center justify-center bg-white lg:hidden"
        >
          <span aria-hidden="true" className="h-[5px] w-11 rounded-[3px] bg-line-strong" />
          <span className="sr-only">{handleLabel}</span>
        </button>
        <div ref={bodyRef} className="px-4 pt-1 pb-5 lg:px-[1.125rem] lg:pt-4">
          {children}
        </div>
      </aside>
      {/* 窄螢幕：下方編輯區打開時，在頁面底部留空間，日曆最後幾列才捲得上來 */}
      {open && <div aria-hidden="true" className={`lg:hidden ${SPACER_HEIGHT[size]}`} />}
    </>
  )
}
