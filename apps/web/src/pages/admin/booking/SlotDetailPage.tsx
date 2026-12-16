import { redirect, type LoaderFunctionArgs } from 'react-router'

/*
 * 舊網址 /admin/slots/:id（操作紀錄等處的連結）：轉到時段設定的行事曆，打開這個時段。
 * 網址只有時段 id，行事曆會先取得時段知道日期；找不到時顯示提示。
 */
export function loader({ params }: LoaderFunctionArgs) {
  const search = new URLSearchParams({ panel: 'slot', slot: params.id ?? '' })
  return redirect(`/admin/slots?${search.toString()}`)
}

export default function SlotDetailPage() {
  return null
}
