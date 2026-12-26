import { useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'

/* 往下超過一個螢幕高才出現；伺服器與 hydration 時一律視為在頂端 */
function subscribe(onChange: () => void) {
  window.addEventListener('scroll', onChange, { passive: true })
  window.addEventListener('resize', onChange)
  return () => {
    window.removeEventListener('scroll', onChange)
    window.removeEventListener('resize', onChange)
  }
}
const readPastFirstScreen = () => window.scrollY > window.innerHeight
const readServer = () => false

function goTop() {
  // 回到頂端後按鈕會隱藏：先把焦點移到主要內容，鍵盤與讀屏使用者接著從頁面開頭往下
  document.getElementById('main')?.focus({ preventScroll: true })
  // 平滑或立即由 html 的 scroll-behavior 決定（減少動態效果時立即跳到）
  window.scrollTo({ top: 0 })
}

/**
 * 右下角直書「回頂端」小牌；手機疊在固定的 LINE 按鈕上方（位置見 index.css 的 .back-to-top）。
 * 預約頁不顯示，避免遮住表單按鈕（與 FloatingLine 相同）。
 */
export default function BackToTop() {
  const { pathname } = useLocation()
  const visible = useSyncExternalStore(subscribe, readPastFirstScreen, readServer)
  if (pathname.startsWith('/appointment')) return null

  return (
    <button type="button" onClick={goTop} aria-label="回頂端" className="back-to-top" data-visible={visible}>
      <svg viewBox="0 0 26 14" aria-hidden="true">
        <path d="M3 11l10-8 10 8" />
      </svg>
      <span className="back-to-top-text">回頂端</span>
    </button>
  )
}
