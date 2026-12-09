import { Link } from 'react-router'
import type { EventSummary } from '../../lib/public-content/types'
import { formatDate, formatTimeRange } from '../../lib/date'
import ImageSlot from './ImageSlot'
import { DemoTag, EventStatus } from './Labels'

interface Props {
  event: EventSummary
  /** 列表第一張封面在首屏（LCP），不 lazy 並提高下載優先順序 */
  priority?: boolean
}

/** 法會列表的一列：整列可點，封面在左；即將舉行／已結束以 API 的判斷為準 */
export default function EventRow({ event, priority = false }: Props) {
  const { upcoming } = event
  const time = formatTimeRange(event.startTime ?? undefined, event.endTime ?? undefined)

  return (
    <article className="group relative grid gap-5 border-b border-line py-8 sm:grid-cols-[13rem_1fr] sm:gap-8 lg:grid-cols-[18rem_1fr] lg:gap-12">
      <div className={upcoming ? '' : 'opacity-70 grayscale'}>
        <ImageSlot
          image={event.cover}
          label="法會活動"
          alt={`${event.title}封面`}
          sizes="(min-width: 1024px) 18rem, (min-width: 640px) 13rem, 100vw"
          className="aspect-[16/10]"
          priority={priority}
          compact
          zoom
        />
      </div>
      <div className="min-w-0 sm:self-center">
        <p className="flex flex-wrap items-center gap-3">
          <EventStatus upcoming={upcoming} />
          {event.isDemo && <DemoTag />}
        </p>
        <h3 className="mt-3 text-[clamp(1.375rem,2.6vw,1.75rem)] tracking-[0.08em]">
          <Link to={`/events/${event.slug}`} className="after:absolute after:inset-0 group-hover:text-vermilion">
            {event.title}
          </Link>
        </h3>
        <dl className="mt-4 grid grid-cols-[3rem_1fr] gap-x-3 gap-y-1 text-ink-soft">
          <dt className="text-ink-muted">日期</dt>
          <dd>{formatDate(event.date)}</dd>
          <dt className="text-ink-muted">時間</dt>
          <dd>{time ?? '整日'}</dd>
          <dt className="text-ink-muted">地點</dt>
          <dd>{event.location}</dd>
        </dl>
      </div>
    </article>
  )
}
