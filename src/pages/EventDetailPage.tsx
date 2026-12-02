import { useParams } from 'react-router'
import { MessageCircle } from 'lucide-react'
import { getEventBySlug, isEventUpcoming } from '../data/events'
import { FALLBACK, contact } from '../data/site'
import { formatDate, formatTimeRange } from '../lib/date'
import { usePageMeta } from '../hooks/usePageMeta'
import BackLink from '../components/ui/BackLink'
import ImageSlot from '../components/ui/ImageSlot'
import InfoList, { Pending } from '../components/ui/InfoList'
import { DemoTag, EventStatus } from '../components/ui/Labels'
import Notice from '../components/ui/Notice'
import NotFoundContent from '../components/ui/NotFoundContent'

export default function EventDetailPage() {
  const { slug } = useParams()
  const event = getEventBySlug(slug)
  usePageMeta(event?.title ?? '找不到法會', event?.summary)

  if (!event) {
    return <NotFoundContent title="找不到這場法會" text="這場法會可能已下架，請回到法會活動查看最新消息。" backTo="/events" backLabel="回到法會活動" />
  }

  const upcoming = isEventUpcoming(event)
  const time = formatTimeRange(event.startTime, event.endTime)

  return (
    <article>
      <div className="wrap pt-6 md:pt-10">
        <BackLink to="/events" label="法會活動" />
      </div>

      <header className="wrap pt-6 pb-10 md:pt-10">
        <p className="hero-rise flex flex-wrap items-center gap-3">
          <EventStatus upcoming={upcoming} />
          {event.isDemo && <DemoTag />}
        </p>
        <h1 className="hero-rise mt-4 text-[clamp(2rem,5.5vw,3.5rem)] leading-tight tracking-[0.12em]">{event.title}</h1>
        {event.isDemo && (
          <Notice className="mt-8 max-w-2xl">此為網站示範內容，並非本宮實際公告；日期與時間不代表實際辦理時間。</Notice>
        )}
      </header>

      <div className="wrap">
        <div className={`-mx-5 md:mx-0 ${upcoming ? '' : 'grayscale-[0.4]'}`}>
          <ImageSlot src={event.image} label="法會活動" alt={`${event.title}封面`} className="aspect-[16/10] md:aspect-[21/9]" priority />
        </div>
      </div>

      <div className="wrap grid gap-12 py-14 md:py-20 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <h2 className="text-xl tracking-[0.1em]">活動說明</h2>
          <div className="mt-5 max-w-[34em] space-y-4 text-ink-soft">
            {event.description.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </div>
        <div className="lg:col-span-5 lg:col-start-8">
          <h2 className="sr-only">活動資訊</h2>
          <InfoList
            items={[
              { label: '日期', value: formatDate(event.date) },
              { label: '時間', value: time ?? <Pending>{FALLBACK.info}</Pending> },
              { label: '地點', value: event.location },
              { label: '報名方式', value: event.registration },
            ]}
          />
          <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary mt-8 w-full sm:w-auto">
            <MessageCircle size={19} aria-hidden="true" />
            LINE 諮詢
          </a>
        </div>
      </div>

      <div className="wrap border-t border-line py-10">
        <BackLink to="/events" label="回到法會列表" />
      </div>
    </article>
  )
}
