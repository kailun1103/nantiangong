import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Link, NavLink, useLocation } from 'react-router'
import { ChevronDown, ExternalLink, LogOut, Menu, X } from 'lucide-react'
import { getErrorMessage } from '../../lib/api/errors'
import { ROLE_LABELS, type CurrentAdmin } from '../../lib/auth'
import { useLogout } from '../../hooks/admin/useLogout'
import PendingChangesButton from '../admin/content/publish-all/PendingChangesButton'
import ConfirmDialog from '../admin/ui/ConfirmDialog'
import { useToast } from '../admin/ui/useToast'
import { hasUnsavedChanges } from '../admin/ui/useUnsavedChangesPrompt'
import Seal from '../ui/Seal'
import { ADMIN_HOME_ITEM, navForRole, type AdminNavGroup, type AdminNavItem } from './adminNav'

interface Props {
  admin: CurrentAdmin
  children: ReactNode
}

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center border-l-2 px-4 tracking-[0.04em] transition-colors ${
    isActive ? 'border-vermilion bg-paper font-medium text-vermilion' : 'border-transparent text-ink-soft hover:bg-paper hover:text-ink'
  }`

function NavItemLink({ item }: { item: AdminNavItem }) {
  return (
    <NavLink to={item.to} end={item.end} className={linkClass}>
      {item.label}
    </NavLink>
  )
}

/** 可摺疊的選單群組；狀態只在本次瀏覽保留 */
function NavGroup({ group }: { group: AdminNavGroup }) {
  const [open, setOpen] = useState(true)
  const listId = useId()
  return (
    <li className="mt-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-10 w-full items-center justify-between px-4 text-sm tracking-[0.12em] text-ink-soft hover:text-ink"
      >
        {group.label}
        <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <ul id={listId} hidden={!open}>
        {group.items.map((item) => (
          <li key={item.to}>
            <NavItemLink item={item} />
          </li>
        ))}
      </ul>
    </li>
  )
}

function AdminBrand() {
  return (
    <Link to={import.meta.env.VITE_PRIVATE_PREVIEW ? '/admin/content/home' : '/admin'} className="flex items-center gap-3">
      <Seal className="size-9 p-1 text-[0.75rem]" />
      <span className="flex flex-col leading-tight">
        <span className="font-serif text-base font-semibold tracking-[0.14em]">南天宮後台</span>
        <span className="text-xs tracking-[0.2em] text-ink-soft">網站管理</span>
      </span>
    </Link>
  )
}

function AccountSummary({ admin }: { admin: CurrentAdmin }) {
  return (
    <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
      <span className="truncate font-medium text-ink">{admin.displayName}</span>
      <span className="text-sm text-ink-soft">{ROLE_LABELS[admin.role]}</span>
    </p>
  )
}

/**
 * 後台外框：桌面左側固定選單、手機可收合選單，頂端顯示目前帳號、角色與登出。
 * 側欄底色 paper-2 上的小字用 ink-soft：ink-muted 在 paper-2 上對比只有 4.49，未達 4.5。
 * 沿用官網紙色與朱紅，但改為一般橫排與較緊湊的行距，以操作清楚為主。
 */
export default function AdminLayout({ admin, children }: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const { pathname } = useLocation()
  const [lastPath, setLastPath] = useState(pathname)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const navId = useId()
  const logout = useLogout()
  const toast = useToast()
  const groups = navForRole(admin.role)

  // 換頁（含上一頁）時收起手機選單
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setMenuOpen(false)
  }

  // 手機選單開啟時：鎖住背景捲動、Esc 關閉並把焦點還給選單按鈕、切到桌面寬度自動收起
  useEffect(() => {
    if (!menuOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const desktop = window.matchMedia('(min-width: 1024px)')
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    const onResize = () => {
      if (desktop.matches) setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    desktop.addEventListener('change', onResize)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
      desktop.removeEventListener('change', onResize)
    }
  }, [menuOpen])

  // 有未儲存的變更時先提醒：登出後無法再儲存，而媒體、時段等表單沒有自動儲存
  function requestLogout() {
    if (hasUnsavedChanges()) setConfirmLogout(true)
    else handleLogout()
  }

  function handleLogout() {
    if (import.meta.env.VITE_PRIVATE_PREVIEW) {
      window.location.assign('/cdn-cgi/access/logout')
      return
    }
    setConfirmLogout(false)
    logout.mutate(undefined, {
      onError: (error) => toast.error('登出失敗', getErrorMessage(error)),
    })
  }

  const logoutButton = (
    <button
      type="button"
      onClick={requestLogout}
      disabled={logout.isPending}
      className="btn btn-outline btn-sm disabled:cursor-wait disabled:opacity-60"
    >
      <LogOut size={16} aria-hidden="true" />
      {logout.isPending ? '登出中…' : '登出'}
    </button>
  )

  return (
    <div className="admin-shell min-h-dvh bg-paper lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a
        href="#admin-main"
        onClick={(e) => {
          // 手機選單開啟時內容欄是 inert，無法聚焦：先同步收起選單再移入焦點
          if (!menuOpen) return
          e.preventDefault()
          flushSync(() => setMenuOpen(false))
          document.getElementById('admin-main')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-ink focus:px-4 focus:py-2 focus:text-paper"
      >
        跳至主要內容
      </a>

      {/* 手機頂列 */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-paper px-4 pt-[env(safe-area-inset-top,0px)] lg:hidden">
        <AdminBrand />
        <div className="flex items-center gap-1">
          <PendingChangesButton compact />
          <button
            ref={menuButtonRef}
            type="button"
            aria-expanded={menuOpen}
            aria-controls={navId}
            onClick={() => setMenuOpen((v) => !v)}
            className="-mr-2 inline-flex size-11 items-center justify-center"
          >
            {menuOpen ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
            <span className="sr-only">{menuOpen ? '關閉後台選單' : '開啟後台選單'}</span>
          </button>
        </div>
      </header>

      {/* 選單：桌面為固定側欄；手機為頂列下方的全螢幕面板，收起時不可聚焦 */}
      {/*
        點選單連結或登出時先收起手機選單：換頁若被「尚未儲存」提醒擋下，路徑不會改變，
        選單不收起的話內容欄維持 inert，裡面的提醒對話框也跟著無法操作
      */}
      <aside
        id={navId}
        onClickCapture={(e) => {
          if (menuOpen && e.target instanceof Element && e.target.closest('a, [data-closes-menu]')) setMenuOpen(false)
        }}
        className={`${menuOpen ? 'flex' : 'hidden'} fixed inset-x-0 top-14 bottom-0 z-20 flex-col overflow-y-auto border-line bg-paper-2 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:border-r`}
      >
        <div className="hidden px-4 pt-6 pb-2 lg:block">
          <AdminBrand />
        </div>
        <div className="border-b border-line px-4 py-4 lg:hidden">
          <AccountSummary admin={admin} />
        </div>
        <nav aria-label="後台選單" className="flex-1 py-4">
          <ul>
            <li>
              {import.meta.env.VITE_PRIVATE_PREVIEW
                ? <p className="px-4 py-2 text-sm text-vermilion">私人預覽站 · 不影響正式網站</p>
                : <NavItemLink item={ADMIN_HOME_ITEM} />}
            </li>
            {groups.map((group) => (
              <NavGroup key={group.id} group={group} />
            ))}
          </ul>
        </nav>
        <div className="flex flex-col gap-3 border-t border-line px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <Link to="/" className="inline-flex min-h-10 items-center gap-1.5 text-ink-soft hover:text-vermilion">
            <ExternalLink size={16} aria-hidden="true" />
            查看官網
          </Link>
          <div className="lg:hidden" data-closes-menu>
            {logoutButton}
          </div>
        </div>
      </aside>

      {/* 手機選單開啟時內容欄被面板蓋住：設為 inert，Tab 不會跑到看不見的欄位（桌面寬度選單會自動收起） */}
      <div className="min-w-0" inert={menuOpen}>
        {/* 桌面頂列：發布變更、目前帳號、角色與登出（header 讓讀屏軟體可用 landmark 跳到這裡；與手機頂列同時只會顯示一個） */}
        <header className="hidden h-16 items-center justify-end gap-5 border-b border-line px-8 lg:flex">
          <PendingChangesButton />
          <AccountSummary admin={admin} />
          {logoutButton}
        </header>
        <main id="admin-main" tabIndex={-1} className="mx-auto w-full max-w-[90rem] px-4 py-6 outline-none md:px-8 md:py-8">
          {children}
        </main>
      </div>

      {/* 放在內容欄外：手機選單開啟時內容欄是 inert，對話框不能在裡面 */}
      <ConfirmDialog
        open={confirmLogout}
        title="尚未儲存，確定要登出嗎？"
        description="這個頁面有尚未儲存的變更，登出後變更會遺失。"
        confirmLabel="登出，不儲存"
        cancelLabel="留在這頁"
        tone="danger"
        onConfirm={handleLogout}
        onCancel={() => setConfirmLogout(false)}
      />
    </div>
  )
}
