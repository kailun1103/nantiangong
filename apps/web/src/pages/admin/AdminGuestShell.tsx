import { Link, Outlet } from 'react-router'
import Seal from '../../components/ui/Seal'

/** 不需登入的帳號頁（登入、忘記密碼、重設密碼、接受邀請）的外框 */
export default function AdminGuestShell() {
  return (
    <div className="flex min-h-dvh flex-col bg-paper-2">
      <header className="wrap flex items-center justify-between gap-4 py-6">
        <Link to="/admin/login" className="flex items-center gap-3">
          <Seal className="size-10 p-1 text-[0.8125rem]" />
          <span className="font-serif text-lg font-semibold tracking-[0.14em]">南天宮後台</span>
        </Link>
        <Link to="/" className="text-ink-soft hover:text-vermilion">
          回到官網
        </Link>
      </header>
      <main id="admin-main" className="wrap flex flex-1 justify-center pt-6 pb-16 md:pt-12">
        <div className="w-full max-w-md border border-line bg-paper px-6 py-8 md:px-8 md:py-10">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
