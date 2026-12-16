import { Navigate, redirect } from 'react-router'

/* 舊網址「待審內容」（/admin/review）：送審步驟已取消，改到「發布變更」 */

export function loader() {
  return redirect('/admin/publish')
}

/** loader 已轉址；保險起見畫面上也直接轉過去 */
export default function ReviewPage() {
  return <Navigate to="/admin/publish" replace />
}
