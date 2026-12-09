import { Link } from 'react-router'
import type { EventSummary } from '../../lib/public-content/types'
import EmptyState from '../ui/EmptyState'
import EventTeaser from '../ui/EventTeaser'
import SectionTitle from '../ui/SectionTitle'

export default function UpcomingEvents({ events }: { events: EventSummary[] }) {
  const hasDemo = events.some((e) => e.isDemo)

  return (
    <section aria-labelledby="home-events" className="border-t border-line">
      <div className="wrap py-20 md:py-28">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <SectionTitle id="home-events" title="近期法會" />
          <Link to="/events" className="text-link">
            全部法會活動
          </Link>
        </div>
        {hasDemo && <p className="mt-4 text-[0.9375rem] text-ink-muted">目前顯示的是網站示範內容，並非本宮實際公告。</p>}

        {events.length === 0 ? (
          <div className="mt-10">
            <EmptyState title="目前沒有即將舉行的法會" text="法會消息確定後會公布在這裡，也可以直接詢問本宮。" />
          </div>
        ) : (
          <ul className="mt-10 grid md:grid-cols-3 md:gap-10">
            {events.map((e) => (
              <li key={e.slug}>
                <EventTeaser event={e} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
