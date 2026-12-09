import { FALLBACK } from '../../data/site'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import Address from './Address'
import ContactActions from './ContactActions'
import InfoList, { Pending } from './InfoList'
import LineQrCode from './LineQrCode'
import PageHeader from './PageHeader'
import NewWindowHint from './NewWindowHint'

/**
 * 聯絡交通內容；官網聯絡頁與網站設定草稿預覽共用。
 * 電話、LINE、QR Code、地址、地圖都由同一份網站設定衍生，修改後不會遺留舊值。
 */
export default function ContactView() {
  const contact = useSiteInfo()

  return (
    <>
      <PageHeader
        title="聯絡交通"
        description={contact.openingHours ? `開放時間：${contact.openingHours}` : `開放時間尚未公布，${FALLBACK.visit}。`}
      />

      <section aria-label="聯絡資訊" className="wrap grid gap-14 pb-20 md:pb-24 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-7">
          <p className="tracking-[0.12em] text-ink-muted">{contact.templeName}</p>
          <Address className="mt-3 text-[clamp(1.875rem,5vw,3.25rem)]" />
          {contact.floor && <p className="mt-4 text-ink-soft">本宮位於{contact.floor}，抵達後請上樓。</p>}

          <InfoList
            className="mt-10"
            items={[
              {
                label: '電話',
                value: (
                  <a href={contact.phoneHref} className="underline decoration-gold underline-offset-4 hover:text-vermilion">
                    {contact.phoneDisplay}
                  </a>
                ),
              },
              {
                label: '官方 LINE',
                value: (
                  <a
                    href={contact.lineUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all underline decoration-gold underline-offset-4 hover:text-vermilion"
                  >
                    {contact.lineUrl.replace(/^https:\/\//, '')}
                    <NewWindowHint />
                  </a>
                ),
              },
              { label: '開放時間', value: contact.openingHours ?? <Pending>{FALLBACK.visit}</Pending> },
              { label: '捷運', value: contact.mrt ?? <Pending>{FALLBACK.info}</Pending> },
              { label: '停車', value: contact.parking ?? <Pending>{FALLBACK.info}</Pending> },
            ]}
          />
        </div>

        <div className="flex flex-col gap-10 lg:col-span-4 lg:col-start-9">
          <ContactActions />
          <figure className="flex items-center gap-5 border-t border-line pt-8">
            <LineQrCode url={contact.lineUrl} className="size-32 shrink-0 border border-line bg-white" />
            <figcaption className="text-ink-soft">
              用手機掃描
              <br />
              加入官方 LINE
            </figcaption>
          </figure>
        </div>
      </section>

      <section aria-labelledby="map-title" className="border-t border-line">
        <div className="wrap py-16 md:py-20">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <h2 id="map-title" className="text-[clamp(1.5rem,3vw,2rem)] tracking-[0.12em]">
              地圖
            </h2>
            <a href={contact.mapsDirectionsUrl} target="_blank" rel="noopener noreferrer" className="text-link">
              在 Google 地圖開啟路線
              <NewWindowHint />
            </a>
          </div>
          <div className="mt-8 -mx-5 bg-paper-3 md:mx-0">
            <iframe
              title={`${contact.templeName}位置地圖`}
              src={contact.mapsEmbedUrl}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              className="block aspect-[4/3] w-full border-0 md:aspect-[21/9]"
            />
          </div>
        </div>
      </section>
    </>
  )
}
