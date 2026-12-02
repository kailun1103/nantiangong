import { Link } from 'react-router'
import { MessageCircle } from 'lucide-react'
import { services } from '../data/services'
import { contact } from '../data/site'
import { usePageMeta } from '../hooks/usePageMeta'
import { SpecialDateNote } from '../components/ui/Labels'
import PageHeader from '../components/ui/PageHeader'

export default function ServicesPage() {
  usePageMeta('服務項目', '南天宮道士壇・禾光道室的服務：補運祭改、天赦日補財庫、鳳凰日補貴人招姻緣、麒麟日補文昌工作運、命盤論事、專項吉事。')

  return (
    <>
      <PageHeader
        title="服務項目"
        description="以下六項服務的辦理方式、日期與費用，都可以先透過官方 LINE 或電話詢問。"
      />

      <section aria-label="服務列表" className="wrap pb-20 md:pb-28">
        <ul className="border-t border-line md:grid md:grid-cols-2">
          {services.map((s) => (
            <li key={s.slug} className="border-b border-line md:odd:border-r md:odd:[&>a]:pl-0 md:even:[&>a]:pr-0">
              <Link
                to={`/services/${s.slug}`}
                className="group flex h-full gap-6 py-8 md:px-8 md:py-10 lg:gap-8 lg:px-10"
              >
                <span
                  aria-hidden="true"
                  className="grid size-20 shrink-0 place-items-center bg-paper-2 font-serif text-[2.5rem] transition-colors duration-300 group-hover:bg-vermilion group-hover:text-paper lg:size-24 lg:text-5xl"
                >
                  {s.mark}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-serif text-[1.375rem] leading-snug font-semibold tracking-[0.08em] transition-colors group-hover:text-vermilion lg:text-2xl">
                    {s.name}
                  </span>
                  <span className="mt-2 text-ink-soft">{s.tagline}</span>
                  {s.specialDateOnly && <SpecialDateNote className="mt-2" />}
                  <span className="mt-4 text-[0.9375rem] tracking-[0.1em] text-ink-muted underline decoration-gold underline-offset-[0.45em] group-hover:text-vermilion">
                    了解這項服務
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="services-help" className="bg-paper-2">
        <div className="wrap flex flex-col gap-8 py-16 md:flex-row md:items-center md:justify-between md:py-20">
          <div>
            <h2 id="services-help" className="text-[clamp(1.5rem,3vw,2rem)] tracking-[0.1em]">
              不確定該選哪一項？
            </h2>
            <p className="mt-3 text-ink-soft">直接說明您的狀況，再由本宮回覆適合的辦理方式。</p>
          </div>
          <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary shrink-0">
            <MessageCircle size={19} aria-hidden="true" />
            LINE 諮詢
          </a>
        </div>
      </section>
    </>
  )
}
