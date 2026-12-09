import { useEffect, useRef } from 'react'
import { Link, Outlet, useSearchParams } from 'react-router'
import { Eye } from 'lucide-react'
import RequireAdmin from '../../components/admin/RequireAdmin'

/** 官網頁首與子選單（sticky）讀這個變數，貼在提示列下方而不被蓋住（見 index.css） */
const HEADER_TOP_VAR = '--site-header-top'

/**
 * 草稿預覽：需登入，但不套後台側欄，讓預覽內容以官網元件呈現；
 * 頂端固定標示「草稿預覽」，避免與公開頁混淆。
 * 手機寬度預覽的 iframe（?embed=1）外層已有完整提示列，框內只留一行精簡標示，
 * 也不放「回到後台」，免得在框內開啟後台。
 */
export default function AdminPreviewShell() {
  const [searchParams] = useSearchParams()
  const embed = searchParams.get('embed') === '1'

  return (
    <RequireAdmin>
      {() => (
        <>
          <PreviewBanner embed={embed} />
          <Outlet />
        </>
      )}
    </RequireAdmin>
  )
}

function PreviewBanner({ embed }: { embed: boolean }) {
  const bannerRef = useRef<HTMLElement>(null)

  // 提示列在窄螢幕會換成兩行，高度不固定：依實際高度設定變數，離開預覽時移除
  useEffect(() => {
    const banner = bannerRef.current
    if (!banner) return
    const root = document.documentElement
    const apply = () => root.style.setProperty(HEADER_TOP_VAR, `${banner.getBoundingClientRect().height}px`)
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(banner)
    return () => {
      observer.disconnect()
      root.style.removeProperty(HEADER_TOP_VAR)
    }
  }, [])

  // 有名稱的 region：讀屏軟體可用 landmark 跳到這裡。不用 <header>，官網頁首已是 banner，避免重複
  return (
    <section ref={bannerRef} aria-label="草稿預覽提示" className="sticky top-0 z-50 border-b border-vermilion bg-vermilion text-white">
      {embed ? (
        <p role="note" className="wrap flex min-h-9 items-center gap-2 py-1 text-sm">
          <Eye size={16} aria-hidden="true" />
          草稿預覽，尚未公開
        </p>
      ) : (
        <div className="wrap flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2">
          <p role="note" className="flex items-center gap-2">
            <Eye size={18} aria-hidden="true" />
            草稿預覽：此頁僅供後台人員檢視，尚未公開
          </p>
          <Link to="/admin" className="underline underline-offset-4">
            回到後台
          </Link>
        </div>
      )}
    </section>
  )
}
