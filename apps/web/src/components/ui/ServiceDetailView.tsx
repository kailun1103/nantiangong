import { Link } from 'react-router'
import { CalendarCheck, MessageCircle, Phone } from 'lucide-react'
import { FALLBACK } from '../../data/site'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import { markSize } from '../../lib/markSize'
import { delay } from '../../lib/motion'
import type { ServiceDetail, ServiceSummary } from '../../lib/public-content/types'
import RichText from '../../lib/rich-text/RichText'
import { hasRichTextContent } from '../../lib/rich-text/parse'
import BackLink from './BackLink'
import ImageSlot from './ImageSlot'
import InfoList, { Pending } from './InfoList'
import Notice from './Notice'
import NewWindowHint from './NewWindowHint'
import ServiceOfferings from './ServiceOfferings'
import ServiceSchedule from './ServiceSchedule'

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
  const { schedule, offerings } = service
  const hasIntro = hasRichTextContent(service.intro)
  // 頁面上已經列出日期時，不再請人到法會活動查日期
  const hasDates = schedule?.groups.some((group) => group.dates.length > 0) ?? false
  const bookingHref = service.bookingEnabled ? `/appointment?service=${encodeURIComponent(service.slug)}` : null
  // 有全年報名的頁面，報名按鈕在內文裡，標題下方不再放一組按鈕
  const hasSignup = Boolean(schedule?.annualSignup)

  return (
    <>
      <div className="wrap pt-6 md:pt-10">
        <BackLink to="/services" label="服務項目" />
      </div>

      {/* 按鈕在手機上放在代表字與標題下方、用整個寬度；寬螢幕對齊標題 */}
      <header className="wrap grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-6 pt-6 pb-12 md:gap-x-10 md:pt-10 md:pb-16">
        <span
          aria-hidden="true"
          className={`hero-rise grid size-20 place-items-center bg-vermilion font-serif text-paper md:row-span-2 md:size-32 ${markSize(service.mark, 'text-[2.5rem] md:text-[4.25rem]', 'text-[1.875rem] md:text-[3rem]')}`}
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
        {!hasSignup && (
          <div className="hero-rise col-span-2 mt-8 flex flex-wrap gap-3 md:col-span-1 md:col-start-2 md:mt-7" style={delay(240)}>
            {bookingHref && (
              <Link to={bookingHref} className="btn btn-primary max-sm:w-full">
                <CalendarCheck size={19} aria-hidden="true" />
                線上預約
              </Link>
            )}
            <a
              href={contact.lineUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`btn whitespace-nowrap max-sm:flex-auto max-sm:px-3 ${bookingHref ? 'btn-outline' : 'btn-primary'}`}
            >
              <MessageCircle size={19} aria-hidden="true" />
              LINE 諮詢
              <NewWindowHint />
            </a>
            <a href={contact.phoneHref} className="btn btn-outline whitespace-nowrap max-sm:flex-auto max-sm:px-3">
              <Phone size={18} aria-hidden="true" />
              撥打電話
            </a>
          </div>
        )}
      </header>

      <div className="wrap pb-20 md:pb-28">
        {service.specialDateOnly && !hasDates && (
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
            sizes="100vw"
            className="mb-10 aspect-[16/10] lg:aspect-[21/9]"
            // 服務主圖在首屏，是這頁的 LCP 元素
            priority
          />
        )}

        {/* 有節日與日期表時，介紹放在最前面當作開頭，不再放進下方的條列 */}
        {schedule && (
          <div className="mb-14 space-y-12 md:mb-16 md:space-y-14">
            {hasIntro && <RichText doc={service.intro} tone="ink" className="max-w-[52em] text-[1.0625rem]" />}
            <ServiceSchedule schedule={schedule} lineUrl={contact.lineUrl} bookingHref={bookingHref} />
          </div>
        )}

        {offerings?.placement === 'TOP' && (
          <div className="mb-14 md:mb-16">
            <ServiceOfferings offerings={offerings} />
          </div>
        )}

        <h2 className="sr-only">服務資訊</h2>
        <InfoList
          items={[
            ...(schedule
              ? []
              : [{ label: '服務介紹', value: hasIntro ? <RichText doc={service.intro} className="max-w-[42em]" /> : <Pending>{FALLBACK.info}</Pending> }]),
            { label: '適用情況', value: listOrPending(service.suitableFor) },
            { label: '準備事項', value: listOrPending(service.preparation) },
            { label: '所需時間', value: service.duration ?? <Pending>{FALLBACK.info}</Pending> },
            { label: '服務費用', value: service.fee ?? <Pending>{FALLBACK.fee}</Pending> },
          ]}
        />

        {offerings?.placement === 'BOTTOM' && (
          <div className="mt-14 md:mt-16">
            <ServiceOfferings offerings={offerings} />
          </div>
        )}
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
