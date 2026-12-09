import { Outlet } from 'react-router'
import RequireAdmin from '../../components/admin/RequireAdmin'
import AdminLayout from '../../components/layout/AdminLayout'

/** 需登入的後台頁：登入閘門＋後台外框（側欄、帳號、登出） */
export default function AdminShell() {
  return (
    <RequireAdmin>
      {(admin) => (
        <AdminLayout admin={admin}>
          <Outlet />
        </AdminLayout>
      )}
    </RequireAdmin>
  )
}
