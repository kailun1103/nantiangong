import { Link } from 'react-router'
import type { TempleEvent } from '../../data/types'
import { formatDate, formatTimeRange } from '../../lib/date'
import { FALLBACK } from '../../data/site'
import ImageSlot from './ImageSlot'
import { DemoTag, EventStatus } from './Labels'

interface Props {
  event: TempleEvent
  upcoming: boolean
}

/** 法會列表的一列：整列可點，封面在左 */
export default function EventRow({ event, upcoming }: Props) {
  const time = formatTimeRange(event.startTime, event.endTime)

  return (
    <article className="group relative grid gap-5 border-b border-line py-8 sm:grid-cols-[13rem_1fr] sm:gap-8 lg:grid-cols-[18rem_1fr] lg:gap-12">
      <div className={upcoming ? '' : 'opacity-70 grayscale'}>
        <ImageSlot src={event.image} label="法會活動" alt={`${event.title}封面`} className="aspect-[16/10]" compact zoom />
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
          <dd>{time ?? FALLBACK.info}</dd>
          <dt className="text-ink-muted">地點</dt>
          <dd>{event.location}</dd>
        </dl>
      </div>
    </article>
  )
}
