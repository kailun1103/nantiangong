import { Link } from 'react-router'
import type { EventSummary } from '../../lib/public-content/types'
import { dateParts, formatTimeRange } from '../../lib/date'
import { DemoTag } from './Labels'

/** 首頁近期法會：以日期為視覺重點 */
export default function EventTeaser({ event }: { event: EventSummary }) {
  const { month, day, weekday } = dateParts(event.date)
  const time = formatTimeRange(event.startTime ?? undefined, event.endTime ?? undefined)

  return (
    <Link to={`/events/${event.slug}`} className="group block border-t border-ink pt-5 pb-8">
      <p className="flex items-baseline gap-3 font-serif">
        <span className="text-[3.25rem] leading-none font-medium tabular-nums transition-colors group-hover:text-vermilion">{day}</span>
        <span className="text-ink-soft tracking-[0.1em]">
          {month}月　週{weekday}
        </span>
      </p>
      <p className="mt-5 flex flex-wrap items-center gap-3">
        <span className="font-serif text-xl font-semibold tracking-[0.08em] group-hover:text-vermilion">{event.title}</span>
        {event.isDemo && <DemoTag />}
      </p>
      {time && <p className="mt-1 text-ink-soft">{time}</p>}
      <span className="mt-4 inline-block text-[0.9375rem] tracking-[0.1em] text-ink-muted underline decoration-gold underline-offset-[0.45em] group-hover:text-vermilion">
        活動詳情
      </span>
    </Link>
  )
}
