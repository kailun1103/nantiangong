import { contact, FALLBACK, mapsDirectionsUrl, mapsEmbedUrl, temple } from '../data/site'
import { usePageMeta } from '../hooks/usePageMeta'
import Address from '../components/ui/Address'
import ContactActions from '../components/ui/ContactActions'
import InfoList, { Pending } from '../components/ui/InfoList'
import LineQrCode from '../components/ui/LineQrCode'
import PageHeader from '../components/ui/PageHeader'

export default function ContactPage() {
  usePageMeta('聯絡交通', `${temple.name}位於${contact.address}，${contact.mrt}。電話 ${contact.phoneDisplay}。`)

  return (
    <>
      <PageHeader title="聯絡交通" description={`開放時間尚未公布，${FALLBACK.visit}。`} />

      <section aria-label="聯絡資訊" className="wrap grid gap-14 pb-20 md:pb-24 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-7">
          <p className="tracking-[0.12em] text-ink-muted">{temple.name}</p>
          <Address className="mt-3 text-[clamp(1.875rem,5vw,3.25rem)]" />
          <p className="mt-4 text-ink-soft">本宮位於二樓，抵達後請上樓。</p>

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
                    {contact.lineUrl.replace('https://', '')}
                  </a>
                ),
              },
              { label: '開放時間', value: contact.openingHours ?? <Pending>{FALLBACK.visit}</Pending> },
              { label: '捷運', value: contact.mrt },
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
            <a href={mapsDirectionsUrl} target="_blank" rel="noopener noreferrer" className="text-link">
              在 Google 地圖開啟路線
            </a>
          </div>
          <div className="mt-8 -mx-5 bg-paper-3 md:mx-0">
            <iframe
              title={`${temple.name}位置地圖`}
              src={mapsEmbedUrl}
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
