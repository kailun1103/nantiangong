import { getPastEvents, getUpcomingEvents } from '../data/events'
import { usePageMeta } from '../hooks/usePageMeta'
import EmptyState from '../components/ui/EmptyState'
import EventRow from '../components/ui/EventRow'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'

export default function EventsPage() {
  usePageMeta('法會活動', '南天宮道士壇・禾光道室的法會與活動消息。')
  const now = new Date()
  const upcoming = getUpcomingEvents(now)
  const past = getPastEvents(now)
  const hasDemo = [...upcoming, ...past].some((e) => e.isDemo)

  return (
    <>
      <PageHeader title="法會活動" description="即將舉行的法會與活動，以及過去的紀錄。報名方式請洽本宮。">
        {hasDemo && (
          <Notice title="目前為示範內容" className="mt-8 max-w-2xl">
            頁面上標示「示範」的法會僅用於展示版面，並非本宮實際公告，日期也不代表實際辦理時間。
          </Notice>
        )}
      </PageHeader>

      <section aria-labelledby="upcoming-title" className="wrap pb-16 md:pb-20">
        <h2 id="upcoming-title" className="flex items-baseline gap-4 border-b border-ink pb-4 text-[clamp(1.5rem,3vw,2rem)] tracking-[0.12em]">
          即將舉行
          <span className="font-sans text-base font-normal tracking-normal text-ink-muted">{upcoming.length} 場</span>
        </h2>
        {upcoming.length === 0 ? (
          <div className="mt-8">
            <EmptyState title="目前沒有即將舉行的法會" text="法會消息確定後會公布在這裡，也可以直接詢問本宮。" />
          </div>
        ) : (
          <ul>
            {upcoming.map((e) => (
              <li key={e.slug}>
                <EventRow event={e} upcoming />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="past-title" className="wrap pb-20 md:pb-28">
        <h2 id="past-title" className="flex items-baseline gap-4 border-b border-ink pb-4 text-[clamp(1.5rem,3vw,2rem)] tracking-[0.12em]">
          已結束
          <span className="font-sans text-base font-normal tracking-normal text-ink-muted">{past.length} 場</span>
        </h2>
        {past.length === 0 ? (
          <p className="py-10 text-ink-soft">目前還沒有過去的法會紀錄。</p>
        ) : (
          <ul>
            {past.map((e) => (
              <li key={e.slug}>
                <EventRow event={e} upcoming={false} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
