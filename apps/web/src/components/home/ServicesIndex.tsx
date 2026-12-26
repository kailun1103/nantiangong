import { Link } from 'react-router'
import { markSize } from '../../lib/markSize'
import type { ServiceSummary } from '../../lib/public-content/types'
import { SpecialDateNote } from '../ui/Labels'
import SectionTitle from '../ui/SectionTitle'

/** 首頁服務索引：精選服務（未設定時為全部已發布服務），依設定順序 */
export default function ServicesIndex({ services }: { services: ServiceSummary[] }) {
  return (
    <section aria-labelledby="home-services" className="border-t border-line">
      <div className="wrap grid gap-12 py-20 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-32">
            <SectionTitle
              id="home-services"
              title="服務項目"
              description={
                <>
                  辦理方式、日期與費用，
                  <br />
                  都可以先透過官方 LINE 或電話詢問。
                </>
              }
            />
            <Link to="/services" className="text-link mt-6">
              查看全部服務
            </Link>
          </div>
        </div>

        {/* md 以上排成兩欄，縮短整體高度；手機維持單欄。只畫列與列之間的分隔線，首列上方與末列下方不畫 */}
        <ul className="grid md:grid-cols-2 md:gap-x-10 lg:col-span-8">
          {services.map((s) => (
            <li key={s.slug} className="border-t border-line first:border-t-0 md:[&:nth-child(2)]:border-t-0">
              <Link to={`/services/${s.slug}`} className="group flex items-start gap-5.5 py-4.5">
                <span
                  aria-hidden="true"
                  className={`grid size-16 shrink-0 place-items-center border border-vermilion-soft bg-vermilion-soft font-serif text-paper transition-colors duration-300 group-hover:border-vermilion group-hover:bg-vermilion ${markSize(s.mark, 'text-[1.875rem]', 'text-[1.5rem]')}`}
                >
                  {s.mark}
                </span>
                <span className="min-w-0">
                  <span className="block font-serif text-[1.25rem] leading-[1.45] font-semibold tracking-[0.08em] transition-colors group-hover:text-vermilion">
                    {s.name}
                  </span>
                  <span className="mt-0.5 block text-[0.9375rem] leading-[1.6] text-ink-soft">{s.tagline}</span>
                  {s.specialDateOnly && <SpecialDateNote className="mt-1 leading-[1.5]" />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
