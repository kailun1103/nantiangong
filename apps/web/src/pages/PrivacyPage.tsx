import type { Route } from './+types/PrivacyPage'
import { FALLBACK } from '../data/site'
import { useSiteInfo } from '../hooks/useSiteInfo'
import { fetchPrivacyNotice } from '../lib/public-content/api.server'
import RichText from '../lib/rich-text/RichText'
import { hasRichTextContent } from '../lib/rich-text/parse'
import { loadOrThrow } from '../lib/routeErrors'
import { findRootData, pageMeta } from '../lib/seo'
import InfoList, { Pending } from '../components/ui/InfoList'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import NewWindowHint from '../components/ui/NewWindowHint'

/*
 * 隱私權告知：顯示網站設定中已發布的告知文字。
 * 內容尚待宮方確認，頁面一律標示「待宮方確認」，不宣稱已完成法律審閱；
 * 尚未設定文字時顯示告知事項的架構，未確認的項目以「待本宮確認」標示，不先寫出未經同意的承諾。
 */

const PENDING = '待本宮確認'

export function loader() {
  return loadOrThrow(async () => ({ notice: await fetchPrivacyNotice() }))
}

export function meta({ location, matches }: Route.MetaArgs) {
  const siteName = findRootData(matches)?.site?.info.templeName ?? '本宮'
  return pageMeta({
    title: '隱私權告知',
    description: `${siteName}網站如何使用您提供的聯絡資料（內容待本宮確認）。`,
    pathname: location.pathname,
    matches,
  })
}

/** 尚未設定告知文字時的架構說明 */
function PrivacyOutline() {
  const contact = useSiteInfo()
  return (
    <InfoList
      className="max-w-3xl"
      items={[
        { label: '蒐集者', value: contact.templeName },
        { label: '蒐集的資料', value: '線上預約時填寫的姓名、聯絡電話，以及選填的 LINE ID 與備註。' },
        { label: '使用目的', value: '聯繫您確認、調整或取消預約，以及安排服務（完整範圍待本宮確認）。' },
        { label: '保存期間', value: <Pending>{PENDING}</Pending> },
        { label: '查詢或刪除', value: <Pending>{PENDING}；目前請透過官方 LINE 或電話提出。</Pending> },
        {
          label: '聯絡方式',
          value: (
            <span>
              電話{' '}
              <a href={contact.phoneHref} className="underline decoration-gold underline-offset-4 hover:text-vermilion">
                {contact.phoneDisplay}
              </a>
              ，或{' '}
              <a
                href={contact.lineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-gold underline-offset-4 hover:text-vermilion"
              >
                官方 LINE
                <NewWindowHint />
              </a>
              。{FALLBACK.info}。
            </span>
          ),
        },
      ]}
    />
  )
}

export default function PrivacyPage({ loaderData }: Route.ComponentProps) {
  const { notice } = loaderData
  return (
    <>
      <PageHeader title="隱私權告知" description="說明本宮網站如何使用您在線上預約時提供的資料。">
        <Notice title="本頁內容待宮方確認" className="mt-8 max-w-2xl">
          以下內容尚待本宮確認，並非已完成法律審閱的正式文件。如有疑問，請直接與本宮聯繫。
        </Notice>
      </PageHeader>

      <section aria-label="告知事項" className="wrap pb-20 md:pb-28">
        {hasRichTextContent(notice) ? <RichText doc={notice} className="max-w-3xl" /> : <PrivacyOutline />}
      </section>
    </>
  )
}
