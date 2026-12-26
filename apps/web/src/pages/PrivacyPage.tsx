import type { ReactNode } from 'react'
import type { Route } from './+types/PrivacyPage'
import { useSiteInfo } from '../hooks/useSiteInfo'
import { fetchPrivacyNotice } from '../lib/public-content/api.server'
import RichText from '../lib/rich-text/RichText'
import { hasRichTextContent } from '../lib/rich-text/parse'
import { loadOrThrow } from '../lib/routeErrors'
import { findRootData, pageMeta } from '../lib/seo'
import { delay } from '../lib/motion'
import NewWindowHint from '../components/ui/NewWindowHint'
import PageHeader from '../components/ui/PageHeader'
import Reveal from '../components/ui/Reveal'

/*
 * 隱私權告知（個人資料保護法第 8 條）：預設顯示下方經宮方確認的全文；網站設定有填寫並發布時改用該內容。
 * 內容必須與實際做法一致，修改下列任一項時要一起改：
 * - 保存三年：apps/api/src/modules/appointments/retention.ts
 * - 備份到期清除（90 天）：apps/api/src/modules/ops/backup-retention.ts、cloudflare/backup.mjs
 * - 預約表單欄位、主機服務（Cloudflare）、嵌入的第三方服務（Google 地圖）
 */

/** 全文最後修改的日期；修改內容時一併更新 */
const LAST_UPDATED = '2026 年 12 月 26 日'

const LINK_CLASS = 'underline decoration-gold underline-offset-4 hover:text-vermilion'

export function loader() {
  return loadOrThrow(async () => ({ notice: await fetchPrivacyNotice() }))
}

export function meta({ location, matches }: Route.MetaArgs) {
  const siteName = findRootData(matches)?.site?.info.templeName ?? '本宮'
  return pageMeta({
    title: '隱私權告知',
    description: `${siteName}如何蒐集、使用、保存與刪除您在線上預約時提供的個人資料。`,
    pathname: location.pathname,
    matches,
  })
}

/** 寬螢幕標題在左、內容在右，用滿版面寬度；捲動到時淡入。一開頁就看得到的前幾項以 wait 依序出現 */
function Item({ title, wait = 0, children }: { title: string; wait?: number; children: ReactNode }) {
  return (
    <Reveal delay={wait}>
      <section className="border-t border-line py-6 lg:grid lg:grid-cols-12 lg:gap-x-16 lg:py-8">
        <h2 className="font-sans text-lg font-medium tracking-[0.06em] lg:col-span-4">{title}</h2>
        <div className="mt-2 space-y-2 text-ink-soft lg:col-span-8 lg:mt-0">{children}</div>
      </section>
    </Reveal>
  )
}

function PrivacyNotice() {
  const { templeName, phoneHref, phoneDisplay, lineUrl } = useSiteInfo()
  return (
    <div>
      <p className="hero-rise pb-8" style={delay(200)}>
        {templeName}（以下稱「本宮」）依《個人資料保護法》第 8 條，向您說明本宮如何使用您在線上預約時提供的資料。
      </p>
      <Item title="一、蒐集者" wait={250}>
        <p>{templeName}</p>
      </Item>
      <Item title="二、蒐集的資料" wait={350}>
        <p>姓名、聯絡電話、預約的服務與時間、您選填的 LINE ID 與備註，以及本宮處理預約時的聯繫紀錄。</p>
        <p>請勿在備註填寫病歷、健康狀況等敏感資料。</p>
      </Item>
      <Item title="三、使用目的" wait={450}>
        <p>用於聯繫、確認、調整或取消預約、安排服務，以及日後查詢預約紀錄與處理爭議，不作其他用途。</p>
      </Item>
      <Item title="四、保存期間">
        <p>
          自預約日期起保存三年，期滿即刪除可識別您身分的內容，僅留存無法識別個人的統計資料。備份中的資料會在備份到期時一併清除。
        </p>
      </Item>
      <Item title="五、使用的對象、方式與地區">
        <p>由本宮負責預約的人員，以電話或 LINE 與您聯繫時使用，不出售或任意提供他人。</p>
        <p>本網站使用 Cloudflare 的主機服務，您的資料可能儲存或傳輸至台灣以外的地區，僅供網站運作使用。</p>
      </Item>
      <Item title="六、您的權利">
        <p>
          您可以向本宮請求查詢、閱覽或取得複製本，也可以請求補充、更正、停止蒐集、處理或利用，以及刪除您的資料。請以電話或官方 LINE
          提出，本宮核對身分後依法處理。
        </p>
      </Item>
      <Item title="七、不提供資料的影響">
        <p>未提供姓名或聯絡電話，將無法完成線上預約。LINE ID 與備註可不填。</p>
      </Item>
      <Item title="八、Google 地圖">
        <p>本網站嵌入 Google 地圖。瀏覽含地圖的頁面時，Google 可能取得您的 IP 位址等連線資訊，並依其隱私權政策處理。</p>
      </Item>
      <Item title="九、聯絡方式">
        <p>
          電話{' '}
          <a href={phoneHref} className={LINK_CLASS}>
            {phoneDisplay}
          </a>
          ，或{' '}
          <a href={lineUrl} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            官方 LINE
            <NewWindowHint />
          </a>
          。
        </p>
      </Item>
      <p className="border-t border-line pt-6 text-[0.9375rem] text-ink-muted">最後更新：{LAST_UPDATED}</p>
    </div>
  )
}

export default function PrivacyPage({ loaderData }: Route.ComponentProps) {
  const { notice } = loaderData
  return (
    <>
      <PageHeader title="隱私權告知" description="說明本宮網站如何使用您在線上預約時提供的資料。" />
      <section aria-label="告知事項" className="wrap pb-20 md:pb-28">
        {hasRichTextContent(notice) ? <RichText doc={notice} className="hero-rise max-w-5xl" /> : <PrivacyNotice />}
      </section>
    </>
  )
}
