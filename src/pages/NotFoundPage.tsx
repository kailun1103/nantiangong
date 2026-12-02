import { usePageMeta } from '../hooks/usePageMeta'
import NotFoundContent from '../components/ui/NotFoundContent'

export default function NotFoundPage() {
  usePageMeta('找不到頁面')
  return (
    <NotFoundContent
      title="找不到這個頁面"
      text="網址可能有誤，或頁面已經移除。可以從服務項目或聯絡交通繼續瀏覽。"
      backTo="/services"
      backLabel="查看服務項目"
    />
  )
}
