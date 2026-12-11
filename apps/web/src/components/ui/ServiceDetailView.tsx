import { Link } from 'react-router'
import { CalendarCheck, MessageCircle, Phone } from 'lucide-react'
import { FALLBACK } from '../../data/site'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import { delay } from '../../lib/motion'
import type { ServiceDetail, ServiceSummary } from '../../lib/public-content/types'
import RichText from '../../lib/rich-text/RichText'
import { hasRichTextContent } from '../../lib/rich-text/parse'
import BackLink from './BackLink'
import ImageSlot from './ImageSlot'
import InfoList, { Pending } from './InfoList'
import Notice from './Notice'
import NewWindowHint from './NewWindowHint'

function listOrPending(items: string[]) {
  if (!items.length) return <Pending>{FALLBACK.info}</Pending>
  return (
    <ul className="space-y-1">
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  )
}

interface Props {
  service: ServiceDetail
  /** 其他已發布服務（頁尾連結） */
  others: ServiceSummary[]
}

/** 服務詳細內容；官網服務頁與服務草稿預覽共用。未確認的欄位顯示洽詢提示 */
export default function ServiceDetailView({ service, others }: Props) {
  const contact = useSiteInfo()

  return (
    <>
      <div className="wrap pt-6 md:pt-10">
        <BackLink to="/services" label="服務項目" />
      </div>

      <header className="wrap flex items-start gap-6 pt-6 pb-12 md:gap-10 md:pt-10 md:pb-16">
        <span
          aria-hidden="true"
          className="hero-rise grid size-20 shrink-0 place-items-center bg-vermilion font-serif text-[2.5rem] text-paper md:size-32 md:text-[4.25rem]"
        >
          {service.mark}
        </span>
        <div className="min-w-0">
          <h1 className="hero-rise text-[clamp(1.875rem,5vw,3.25rem)] leading-tight tracking-[0.1em]" style={delay(80)}>
            {service.name}
          </h1>
          {service.tagline && (
            <p className="hero-rise mt-4 text-lg text-ink-soft" style={delay(160)}>
              {service.tagline}
            </p>
          )}
        </div>
      </header>

      {/* 窄螢幕明確設為單欄（minmax(0,1fr)），任一欄的長內容都不會把整個 grid 撐得比螢幕寬 */}
      <div className="wrap grid grid-cols-1 gap-12 pb-20 md:pb-28 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-7">
          {service.specialDateOnly && (
            <Notice title="僅於特定日期辦理" className="mb-10">
              <p>實際辦理日期請參考法會活動，或直接洽詢本宮。</p>
              <Link to="/events" className="text-link mt-1">
                查看法會活動
              </Link>
            </Notice>
          )}

          {service.image && (
            <ImageSlot
              image={service.image}
              label={service.name}
              alt={service.name}
              sizes="(min-width: 1024px) 55vw, 100vw"
              className="mb-10 aspect-[16/10]"
              // 服務主圖在首屏，是這頁的 LCP 元素
              priority
            />
          )}

          <h2 className="sr-only">服務資訊</h2>
          <InfoList
            items={[
              {
                label: '服務介紹',
                value: hasRichTextContent(service.intro) ? <RichText doc={service.intro} /> : <Pending>{FALLBACK.info}</Pending>,
              },
              { label: '適用情況', value: listOrPending(service.suitableFor) },
              { label: '準備事項', value: listOrPending(service.preparation) },
              { label: '所需時間', value: service.duration ?? <Pending>{FALLBACK.info}</Pending> },
              { label: '服務費用', value: service.fee ?? <Pending>{FALLBACK.fee}</Pending> },
            ]}
          />
        </div>

        <aside aria-labelledby="service-contact" className="lg:col-span-4 lg:col-start-9">
          <div className="border-t-2 border-ink pt-6 lg:sticky lg:top-32">
            <h2 id="service-contact" className="text-xl tracking-[0.1em]">
              洽詢與預約
            </h2>
            <p className="mt-3 text-ink-soft">
              {service.bookingEnabled ? '可以線上預約，也可以先透過官方 LINE 或電話詢問。' : '預約請透過官方 LINE 或電話與本宮聯繫。'}
            </p>
            <div className="mt-6 flex flex-col gap-3">
              {service.bookingEnabled && (
                <Link to={`/appointment?service=${encodeURIComponent(service.slug)}`} className="btn btn-primary w-full">
                  <CalendarCheck size={19} aria-hidden="true" />
                  線上預約
                </Link>
              )}
              <a
                href={contact.lineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`btn w-full ${service.bookingEnabled ? 'btn-outline' : 'btn-primary'}`}
              >
                <MessageCircle size={19} aria-hidden="true" />
                LINE 諮詢
                <NewWindowHint />
              </a>
              <a href={contact.phoneHref} className="btn btn-outline w-full">
                <Phone size={18} aria-hidden="true" />
                撥打電話
              </a>
            </div>
          </div>
        </aside>
      </div>

      {others.length > 0 && (
        <section aria-labelledby="other-services" className="border-t border-line">
          <div className="wrap py-16 md:py-20">
            <h2 id="other-services" className="text-xl tracking-[0.1em]">
              其他服務
            </h2>
            <ul className="mt-6 flex flex-wrap gap-x-8 gap-y-2">
              {others.map((s) => (
                <li key={s.slug}>
                  <Link to={`/services/${s.slug}`} className="text-link font-normal">
                    {s.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  )
}
