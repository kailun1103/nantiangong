import { Link } from 'react-router'
import type { ServiceSummary } from '../../lib/public-content/types'
import { SpecialDateNote } from '../ui/Labels'
import SectionTitle from '../ui/SectionTitle'

/** 首頁服務索引：精選服務（未設定時為全部已發布服務），依設定順序 */
export default function ServicesIndex({ services }: { services: ServiceSummary[] }) {
  return (
    <section aria-labelledby="home-services" className="border-t border-line">
      <div className="wrap grid gap-12 py-20 md:py-28 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-32">
            <SectionTitle
              id="home-services"
              title="服務項目"
              description="辦理方式、日期與費用，都可以先透過官方 LINE 或電話詢問。"
            />
            <Link to="/services" className="text-link mt-6">
              查看全部服務
            </Link>
          </div>
        </div>

        <ul className="border-t border-line lg:col-span-8">
          {services.map((s) => (
            <li key={s.slug} className="border-b border-line">
              <Link to={`/services/${s.slug}`} className="group flex items-start gap-5 py-6 md:gap-8 md:py-8">
                <span
                  aria-hidden="true"
                  className="grid size-12 shrink-0 place-items-center border border-line-strong font-serif text-2xl transition-colors duration-300 group-hover:border-vermilion group-hover:bg-vermilion group-hover:text-paper md:size-14 md:text-[1.75rem]"
                >
                  {s.mark}
                </span>
                <span className="min-w-0 pt-0.5">
                  <span className="block font-serif text-[clamp(1.25rem,2.4vw,1.625rem)] leading-snug font-semibold tracking-[0.08em] transition-colors group-hover:text-vermilion">
                    {s.name}
                  </span>
                  <span className="mt-1.5 block text-ink-soft">{s.tagline}</span>
                  {s.specialDateOnly && <SpecialDateNote className="mt-2" />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
