import { Link } from 'react-router'
import type { EventSummary } from '../../lib/public-content/types'
import { dateParts, formatDate, formatTimeRange } from '../../lib/date'
import ImageSlot from './ImageSlot'
import { DemoTag, EventStatus } from './Labels'

interface Props {
  event: EventSummary
  /** 列表第一張封面在首屏（LCP），不 lazy 並提高下載優先順序 */
  priority?: boolean
}

/**
 * 法會列表的一格（平板以上一列兩格）：封面在上、左下角蓋日期章，整格可點；
 * 即將舉行／已結束以 API 的判斷為準。已結束的日期章改灰並加上年份，避免與今年混淆。
 */
export default function EventRow({ event, priority = false }: Props) {
  const { upcoming } = event
  const time = formatTimeRange(event.startTime ?? undefined, event.endTime ?? undefined)
  const { year, month, day, weekday } = dateParts(event.date)

  return (
    <article className="group relative flex h-full flex-col border-b border-line pt-8 pb-8 md:pt-10">
      <div className="relative">
        <div className={upcoming ? '' : 'opacity-70 grayscale'}>
          <ImageSlot
            image={event.cover}
            label="法會活動"
            alt={`${event.title}封面`}
            sizes="(min-width: 1216px) 34rem, (min-width: 768px) 50vw, 100vw"
            className="aspect-[16/10]"
            priority={priority}
            compact
            zoom
          />
        </div>
        <p
          className={`absolute bottom-0 left-0 flex w-24 flex-col items-center pt-3 pb-2.5 leading-tight text-paper ${
            upcoming ? 'bg-vermilion-light' : 'bg-ink-muted'
          }`}
        >
          <span className="sr-only">{formatDate(event.date)}</span>
          <span aria-hidden="true" className={`text-sm ${upcoming ? 'tracking-[0.12em]' : 'tracking-normal'}`}>
            {upcoming ? `${month}月` : `${year}年${month}月`}
          </span>
          <span aria-hidden="true" className="font-serif text-[2.75rem] leading-[1.1] font-semibold tracking-normal">
            {day}
          </span>
          <span aria-hidden="true" className="text-sm tracking-[0.12em]">
            週{weekday}
          </span>
        </p>
      </div>
      <div className="mt-6 min-w-0">
        <p className="flex flex-wrap items-center gap-3">
          <EventStatus upcoming={upcoming} />
          {event.isDemo && <DemoTag />}
        </p>
        <h3 className="mt-3 text-[clamp(1.375rem,2.6vw,1.75rem)] tracking-[0.08em]">
          <Link to={`/events/${event.slug}`} className="after:absolute after:inset-0 group-hover:text-vermilion">
            {event.title}
          </Link>
        </h3>
        <dl className="mt-3 space-y-1 text-ink-soft">
          <div className="flex gap-2.5">
            <dt className="mt-[0.4em] shrink-0">
              <ClockIcon />
              <span className="sr-only">時間</span>
            </dt>
            <dd>{time ?? '整日'}</dd>
          </div>
          <div className="flex gap-2.5">
            <dt className="mt-[0.4em] shrink-0">
              <PinIcon />
              <span className="sr-only">地點</span>
            </dt>
            <dd className="min-w-0">{event.location}</dd>
          </div>
        </dl>
      </div>
    </article>
  )
}

const iconProps = {
  'aria-hidden': true,
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  className: 'block text-gold',
} as const

function ClockIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

function PinIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  )
}
