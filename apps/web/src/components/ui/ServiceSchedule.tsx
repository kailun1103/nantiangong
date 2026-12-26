import { CalendarCheck, MessageCircle } from 'lucide-react'
import { Link } from 'react-router'
import { dateParts, taipeiToday } from '../../lib/date'
import { toPhrases } from '../../lib/phrases'
import type { ServiceSchedule as Schedule } from '../../lib/public-content/types'
import NewWindowHint from './NewWindowHint'

interface Props {
  schedule: Schedule
  lineUrl: string
  /** 線上預約網址；沒有開放時為 null */
  bookingHref: string | null
}

/** 依句讀換行：每個短句不拆開，不會只剩一個字掉到下一行；作者的換行照留 */
function Phrased({ text }: { text: string }) {
  return text.split('\n').map((line, index) => (
    <span key={index} className="block min-h-[1lh]">
      {toPhrases(line).map((phrase, i) => (
        <span key={i} className="inline-block">
          {phrase}
        </span>
      ))}
    </span>
  ))
}

/** 日期表的一天：2/25（四）；已過的日期變淡 */
function DateItem({ iso, past, showYear }: { iso: string; past: boolean; showYear: boolean }) {
  const { year, month, day, weekday } = dateParts(iso)
  return (
    <li className={`break-inside-avoid border-b border-line py-2.5 tabular-nums ${past ? 'text-ink-muted' : 'text-ink'}`}>
      <time dateTime={iso}>
        <span className={`font-serif text-[1.1875rem] tracking-[0.04em] ${past ? '' : 'font-semibold'}`}>
          {showYear && `${year}/`}
          {month}/{day}
        </span>
        <span className="text-[0.9375rem] text-ink-muted">（{weekday}）</span>
      </time>
      {past && <span className="sr-only">已過</span>}
    </li>
  )
}

/**
 * 服務頁的節日介紹、日期表與全年報名（例如麒麟日・鳳凰日）。
 * 順序：各節日並排說明 → 日期表 → 全年報名；沒有內容的部分不顯示。
 */
export default function ServiceSchedule({ schedule, lineUrl, bookingHref }: Props) {
  const { title, note, groups, annualSignup } = schedule
  const today = taipeiToday()
  const dated = groups.filter((group) => group.dates.length > 0)
  // 日期表以同一年為主；跨到下一年的日期另外標出年份
  const mainYear = dated[0]?.dates[0]?.slice(0, 4)

  return (
    <>
      {groups.length > 0 && (
        <section aria-label="節日說明" className={`grid border-t border-line ${groups.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {groups.map((group, index) => (
            <div
              key={index}
              className="border-b border-line py-7 sm:px-8 sm:odd:border-r sm:odd:pl-0 sm:even:pr-0"
            >
              <h2 className="text-[1.625rem] leading-snug tracking-[0.12em]">{group.name}</h2>
              {group.audience && <p className="mt-1 font-serif text-lg tracking-[0.1em] text-vermilion">{group.audience}</p>}
              {group.summary && <p className="mt-4 font-medium">{group.summary}</p>}
              {group.description && (
                <p className="mt-2 leading-relaxed text-ink-soft">
                  <Phrased text={group.description} />
                </p>
              )}
            </div>
          ))}
        </section>
      )}

      {dated.length > 0 && (
        <section aria-labelledby="service-dates">
          <h2 id="service-dates" className="text-[clamp(1.375rem,2.6vw,1.75rem)] tracking-[0.1em]">
            {title ?? '辦理日期'}
            {/* 日期只寫月日，標題用干支年時補上西元年 */}
            {mainYear && !title?.includes(mainYear) && (
              <span className="ml-3 font-sans text-base font-normal tracking-[0.04em] text-ink-muted">{mainYear} 年</span>
            )}
          </h2>
          {note && (
            <p className="mt-3 leading-relaxed text-ink-soft">
              <Phrased text={note} />
            </p>
          )}
          {/* 手機也並排：日期很短，兩欄一起看才好對照 */}
          <div className={`mt-6 grid gap-x-6 gap-y-10 sm:gap-x-10 ${dated.length > 1 ? 'grid-cols-2' : ''}`}>
            {dated.map((group, index) => (
              <div key={index} className="min-w-0">
                <h3 className="flex flex-wrap items-baseline gap-x-3 border-b border-ink pb-2 text-lg tracking-[0.1em]">
                  {group.name}
                  {group.audience && <span className="font-sans text-[0.9375rem] font-normal tracking-[0.04em] text-vermilion">{group.audience}</span>}
                </h3>
                {/* 寬螢幕把日期再排成兩欄（先由上往下），縮短表格 */}
                <ul className="md:columns-2 md:gap-x-8">
                  {group.dates.map((iso) => (
                    <DateItem key={iso} iso={iso} past={iso < today} showYear={iso.slice(0, 4) !== mainYear} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {annualSignup && (
        <section
          aria-labelledby="service-annual"
          className="flex flex-col gap-6 bg-paper-2 px-6 py-8 md:px-10 md:py-10 lg:flex-row lg:items-center lg:justify-between lg:gap-12"
        >
          <div className="min-w-0">
            <h2 id="service-annual" className="text-[clamp(1.375rem,2.6vw,1.75rem)] tracking-[0.1em]">
              全年報名
            </h2>
            <p className="mt-4 leading-loose text-ink-soft">
              <Phrased text={annualSignup} />
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-3 lg:items-stretch">
            <a href={lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
              <MessageCircle size={19} aria-hidden="true" />
              LINE 報名全年
              <NewWindowHint />
            </a>
            {bookingHref && (
              <Link to={bookingHref} className="btn btn-outline">
                <CalendarCheck size={19} aria-hidden="true" />
                線上預約
              </Link>
            )}
          </div>
        </section>
      )}
    </>
  )
}
