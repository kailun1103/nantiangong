import { useLayoutEffect, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router'
import type { Route } from './+types/PublicLayout'
import RouteErrorContent from '../ui/RouteErrorContent'
import Header from './Header'
import Footer from './Footer'
import FloatingLine from './FloatingLine'
import BackToTop from './BackToTop'

/**
 * 換頁時暫時關閉平滑捲動：全站 CSS 讓頁內錨點平滑捲動，
 * 但換頁回到頂端、上一頁還原位置應該立即完成。
 * 本 effect 在 root 的 <ScrollRestoration /> 之前執行（同一次提交、樹狀順序在前）。
 */
function useInstantScrollOnNavigation() {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.scrollBehavior = 'auto'
    const frame = requestAnimationFrame(() => {
      root.style.scrollBehavior = ''
    })
    return () => {
      cancelAnimationFrame(frame)
      root.style.scrollBehavior = ''
    }
  }, [pathname])
}

/** 官網外框：頁首、頁尾、回頂端與手機 LINE 按鈕；錯誤畫面也沿用，訪客仍可導覽 */
function PublicChrome({ children }: { children: ReactNode }) {
  useInstantScrollOnNavigation()
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-ink focus:px-4 focus:py-2 focus:text-paper"
      >
        跳至主要內容
      </a>
      <Header />
      {/*
        overflow-x-clip：進場動畫（例如預約步驟的 translateX）會把貼齊螢幕邊緣的區塊暫時推出畫面，
        手機瀏覽器的版面寬度一旦被撐開就不會縮回，固定定位的手機選單也會跟著變寬而出現橫向捲動。
        clip 不建立捲動容器，不影響內部的 sticky 元素。
      */}
      <main id="main" tabIndex={-1} className="overflow-x-clip outline-none">
        {children}
      </main>
      <Footer />
      <BackToTop />
      <FloatingLine />
    </>
  )
}

export default function PublicLayout() {
  const { pathname } = useLocation()
  return (
    <PublicChrome>
      <div key={pathname} className="page-enter">
        <Outlet />
      </div>
    </PublicChrome>
  )
}

/** 公開頁未自行處理的錯誤：404 顯示找不到頁面，其他顯示暫時失敗（狀態碼由伺服器依錯誤設定） */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <PublicChrome>
      <RouteErrorContent error={error} />
    </PublicChrome>
  )
}
