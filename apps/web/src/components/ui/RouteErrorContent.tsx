import { isNotFoundError } from '../../lib/routeErrors'
import NotFoundContent from './NotFoundContent'
import TemporaryErrorContent from './TemporaryErrorContent'

interface Props {
  error: unknown
  /** 404 時的說明與返回位置，詳細頁可提供更明確的文字 */
  notFound?: { title: string; text: string; backTo: string; backLabel: string }
}

const DEFAULT_NOT_FOUND = {
  title: '找不到這個頁面',
  text: '網址可能有誤，或頁面已經移除。可以從服務項目或聯絡交通繼續瀏覽。',
  backTo: '/services',
  backLabel: '查看服務項目',
}

/** 公開頁錯誤邊界的內容：404 用既有的找不到畫面，其他錯誤顯示暫時失敗 */
export default function RouteErrorContent({ error, notFound = DEFAULT_NOT_FOUND }: Props) {
  if (isNotFoundError(error)) return <NotFoundContent {...notFound} />
  return <TemporaryErrorContent />
}
