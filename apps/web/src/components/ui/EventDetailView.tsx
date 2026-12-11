import { MessageCircle } from 'lucide-react'
import { FALLBACK } from '../../data/site'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import { formatDate, formatTimeRange } from '../../lib/date'
import type { EventDetail } from '../../lib/public-content/types'
import RichText from '../../lib/rich-text/RichText'
import { toSafeLink } from '../../lib/rich-text/links'
import { hasRichTextContent } from '../../lib/rich-text/parse'
import BackLink from './BackLink'
import ImageSlot from './ImageSlot'
import InfoList, { Pending } from './InfoList'
import { DemoTag, EventStatus } from './Labels'
import Notice from './Notice'
import NewWindowHint from './NewWindowHint'
import SocialFollowBand from './SocialFollowBand'

/** 報名方式：說明文字與報名連結；都沒有時顯示洽詢提示 */
function Registration({ event }: { event: EventDetail }) {
  const link = event.registrationLink ? toSafeLink(event.registrationLink.href) : null
  if (!event.registration && !link) return <Pending>{FALLBACK.info}</Pending>
  return (
    <div className="space-y-2">
      {event.registration && <p>{event.registration}</p>}
      {event.registrationLink && link && (
        <a
          href={link.href}
          {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          className="text-link"
        >
          {event.registrationLink.label}
          {link.external && <NewWindowHint />}
        </a>
      )}
    </div>
  )
}

/** 法會詳細內容；官網活動頁與活動草稿預覽共用。即將舉行／已結束以 API 的判斷為準 */
export default function EventDetailView({ event }: { event: EventDetail }) {
  const contact = useSiteInfo()
  const { upcoming } = event
  const time = formatTimeRange(event.startTime ?? undefined, event.endTime ?? undefined)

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
        {event.summary && <p className="hero-rise mt-5 max-w-[38em] text-lg text-ink-soft">{event.summary}</p>}
        {event.isDemo && (
          <Notice className="mt-8 max-w-2xl">此為網站示範內容，並非本宮實際公告；日期與時間不代表實際辦理時間。</Notice>
        )}
      </header>

      <div className="wrap">
        <div className={`-mx-5 md:mx-0 ${upcoming ? '' : 'grayscale-[0.4]'}`}>
          <ImageSlot
            image={event.cover}
            label="法會活動"
            alt={`${event.title}封面`}
            sizes="(min-width: 1280px) 1200px, 100vw"
            className="aspect-[16/10] md:aspect-[21/9]"
            priority
          />
        </div>
      </div>

      {/* 窄螢幕明確設為單欄（minmax(0,1fr)），任一欄的長內容都不會把整個 grid 撐得比螢幕寬 */}
      <div className="wrap grid grid-cols-1 gap-12 py-14 md:py-20 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <h2 className="text-xl tracking-[0.1em]">活動說明</h2>
          {hasRichTextContent(event.description) ? (
            <RichText doc={event.description} className="mt-5 max-w-[34em]" />
          ) : (
            <p className="mt-5 text-ink-muted">{FALLBACK.info}</p>
          )}
        </div>
        <div className="lg:col-span-5 lg:col-start-8">
          <h2 className="sr-only">活動資訊</h2>
          <InfoList
            items={[
              { label: '日期', value: formatDate(event.date) },
              { label: '時間', value: time ?? '整日' },
              { label: '地點', value: event.location },
              { label: '報名方式', value: <Registration event={event} /> },
            ]}
          />
          <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary mt-8 w-full sm:w-auto">
            <MessageCircle size={19} aria-hidden="true" />
            LINE 諮詢
            <NewWindowHint />
          </a>
        </div>
      </div>

      <SocialFollowBand
        instagram={contact.instagramAccounts}
        facebook={contact.facebookAccounts}
        className="wrap pb-14 md:pb-20"
      />

      <div className="wrap border-t border-line py-10">
        <BackLink to="/events" label="回到法會列表" />
      </div>
    </article>
  )
}
