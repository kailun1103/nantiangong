import type { AdminRole } from '../../lib/auth'

/* 後台選單（admin-spec §1）。roles 未填表示所有角色可見；隱藏只是畫面處理，API 仍會檢查權限。 */

export interface AdminNavItem {
  to: string
  label: string
  roles?: readonly AdminRole[]
  /** 只在網址完全相符時標示目前頁（總覽用，避免所有 /admin/* 都被標示） */
  end?: boolean
}

export interface AdminNavGroup {
  id: string
  label: string
  items: AdminNavItem[]
}

/** 選單最上方的單獨項目 */
export const ADMIN_HOME_ITEM: AdminNavItem = { to: '/admin', label: '工作總覽', end: true }

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    id: 'booking',
    label: '預約',
    items: [
      { to: '/admin/appointments', label: '預約管理' },
      { to: '/admin/slots', label: '時段設定' },
      { to: '/admin/booking-services', label: '服務預約設定' },
    ],
  },
  {
    id: 'content',
    label: '網站內容',
    items: [
      { to: '/admin/content/home', label: '首頁' },
      { to: '/admin/content/events', label: '法會活動' },
      { to: '/admin/content/services', label: '服務介紹' },
      { to: '/admin/content/temple', label: '宮廟沿革' },
      { to: '/admin/content/deities', label: '神明與護法' },
      { to: '/admin/content/priests', label: '道長' },
      { to: '/admin/content/site-settings', label: '網站資訊與 SEO' },
      { to: '/admin/publish', label: '待發布' },
    ],
  },
  {
    id: 'media',
    label: '媒體',
    items: [{ to: '/admin/media', label: '照片與媒體庫' }],
  },
  {
    id: 'system',
    label: '帳號與系統',
    items: [
      { to: '/admin/audit', label: '操作紀錄' },
      { to: '/admin/users', label: '管理員帳號', roles: ['SUPERVISOR'] },
      { to: '/admin/maintenance', label: '維護與備份', roles: ['SUPERVISOR'] },
      { to: '/admin/profile', label: '個人設定' },
    ],
  },
]

/** 依角色過濾選單；整組都看不到時移除該組 */
export function navForRole(role: AdminRole): AdminNavGroup[] {
  const groups = import.meta.env.VITE_PRIVATE_PREVIEW
    ? ADMIN_NAV.flatMap((group) => {
        if (group.id === 'system' && role === 'SUPERVISOR') {
          return [{ ...group, items: group.items.filter(({ to }) => to === '/admin/users' || to === '/admin/audit') }]
        }
        return group.id === 'booking' || group.id === 'content' || group.id === 'media' ? [group] : []
      })
    : ADMIN_NAV
  return groups.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.roles || item.roles.includes(role)),
  })).filter((group) => group.items.length > 0)
}
