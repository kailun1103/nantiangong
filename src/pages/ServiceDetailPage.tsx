import { Link, useParams } from 'react-router'
import { MessageCircle, Phone } from 'lucide-react'
import { getServiceBySlug, services } from '../data/services'
import { FALLBACK, contact } from '../data/site'
import { usePageMeta } from '../hooks/usePageMeta'
import BackLink from '../components/ui/BackLink'
import ImageSlot from '../components/ui/ImageSlot'
import InfoList, { Pending } from '../components/ui/InfoList'
import Notice from '../components/ui/Notice'
import NotFoundContent from '../components/ui/NotFoundContent'
import { delay } from '../lib/motion'

function listOrPending(items?: string[]) {
  if (!items?.length) return <Pending>{FALLBACK.info}</Pending>
  return (
    <ul className="space-y-1">
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  )
}

export default function ServiceDetailPage() {
  const { slug } = useParams()
  const service = getServiceBySlug(slug)
  usePageMeta(service?.name ?? '找不到服務', service ? `${service.name}：${service.tagline}服務內容與費用請洽本宮。` : undefined)

  if (!service) {
    return <NotFoundContent title="找不到這項服務" text="這個網址沒有對應的服務，請回到服務項目重新選擇。" backTo="/services" backLabel="回到服務項目" />
  }

  const others = services.filter((s) => s.slug !== service.slug)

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
          <p className="hero-rise mt-4 text-lg text-ink-soft" style={delay(160)}>
            {service.tagline}
          </p>
        </div>
      </header>

      <div className="wrap grid gap-12 pb-20 md:pb-28 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-7">
          {service.specialDateOnly && (
            <Notice title="僅於特定日期辦理" className="mb-10">
              <p>實際辦理日期請參考法會活動，或直接洽詢本宮。</p>
              <Link to="/events" className="text-link mt-1">
                查看法會活動
              </Link>
            </Notice>
          )}

          {service.image && <ImageSlot src={service.image} label={service.name} alt={service.name} className="mb-10 aspect-[16/10]" />}

          <h2 className="sr-only">服務資訊</h2>
          <InfoList
            items={[
              { label: '服務介紹', value: service.intro ?? <Pending>{FALLBACK.info}</Pending> },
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
            <p className="mt-3 text-ink-soft">正式預約請透過官方 LINE 或電話與本宮聯繫。</p>
            <div className="mt-6 flex flex-col gap-3">
              <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary w-full">
                <MessageCircle size={19} aria-hidden="true" />
                LINE 諮詢
              </a>
              <a href={contact.phoneHref} className="btn btn-outline w-full">
                <Phone size={18} aria-hidden="true" />
                撥打電話
              </a>
            </div>
            <div className="mt-6 border-t border-line pt-5">
              <Link to={`/appointment?service=${service.slug}`} className="text-link">
                預約流程展示
              </Link>
              <p className="mt-1 text-[0.9375rem] text-ink-muted">線上預約建置中，目前僅提供操作展示。</p>
            </div>
          </div>
        </aside>
      </div>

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
    </>
  )
}
