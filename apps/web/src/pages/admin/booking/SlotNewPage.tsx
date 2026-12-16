import { redirect, type LoaderFunctionArgs } from 'react-router'
import { isIsoDate } from '../../../components/admin/booking/calendar/useWorkspaceUrl'

/*
 * 舊網址 /admin/slots/new?date=YYYY-MM-DD：轉到時段設定的行事曆，打開「新增時段」。
 * 日期已過或無效時由行事曆改用今天。
 */
export function loader({ request }: LoaderFunctionArgs) {
  const date = new URL(request.url).searchParams.get('date')
  const params = new URLSearchParams({ panel: 'new' })
  if (isIsoDate(date)) {
    params.set('pday', date)
    params.set('date', date)
  }
  return redirect(`/admin/slots?${params.toString()}`)
}

export default function SlotNewPage() {
  return null
}
