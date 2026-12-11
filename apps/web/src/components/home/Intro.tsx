import { Link } from 'react-router'
import { usePublicSite } from '../../hooks/useSiteInfo'
import { toChineseNumber } from '../../lib/public-content/format'
import type { HomeView } from '../../lib/public-content/types'
import RichText from '../../lib/rich-text/RichText'
import { hasRichTextContent } from '../../lib/rich-text/parse'
import ImageSlot from '../ui/ImageSlot'
import InfoList, { type InfoItem } from '../ui/InfoList'
import Reveal from '../ui/Reveal'

/** 本宮簡介：宗旨、主祀、祖廟、宗派引用宮廟資料，簡介文字來自首頁設定 */
export default function Intro({ home }: { home: HomeView }) {
  const { info, temple } = usePublicSite()
  const principles = temple.principles
  const mainDeity = temple.mainDeity
  const facts: InfoItem[] = []
  if (mainDeity) {
    facts.push({ label: '主祀', value: mainDeity.statueCount ? `${mainDeity.name}（奉祀${toChineseNumber(mainDeity.statueCount)}尊）` : mainDeity.name })
    if (mainDeity.ancestralTemple) facts.push({ label: '祖廟', value: mainDeity.ancestralTemple })
  }
  if (temple.lineage) facts.push({ label: '宗派', value: temple.lineage })

  return (
    <section aria-labelledby="intro-title" className="border-t border-line">
      <div className="wrap py-20">
        {/* 窄螢幕照片在上、簡介在下；寬螢幕照片在左，簡介在右並垂直置中，兩者之間為直書宗旨。
            窄螢幕明確設為單欄（minmax(0,1fr)），簡介裡的長內容不會把整個 grid 撐得比螢幕寬 */}
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-5 lg:row-start-1">
            <ImageSlot
              image={home.interiorImage}
              label="宮內與神壇"
              alt={`${info.templeName}宮內與神壇`}
              sizes="(min-width: 1024px) 40vw, 100vw"
              className="aspect-[4/3] lg:aspect-[4/5]"
            />
          </Reveal>

          {principles.length > 0 && (
            /* 寬螢幕：直書宗旨，上下細金線與照片等高 */
            <div className="hidden lg:col-start-6 lg:row-start-1 lg:flex lg:flex-col lg:items-center lg:self-stretch lg:justify-self-center">
              <span aria-hidden="true" className="w-px flex-1 bg-linear-to-b from-transparent to-gold to-40%" />
              <p className="flex flex-col items-center py-6">
                <span className="vertical font-serif text-2xl leading-none tracking-[0.6em] text-ink">{principles.join('')}</span>
                <span className="vertical mt-3.5 text-xs tracking-[0.35em] text-ink-muted">本宮宗旨</span>
              </p>
              <span aria-hidden="true" className="w-px flex-1 bg-linear-to-t from-transparent to-gold to-40%" />
            </div>
          )}

          <div className="lg:col-span-6 lg:col-start-7 lg:row-start-1 lg:self-center">
            {principles.length > 0 && (
              /* 窄螢幕沒有直書的空間，改為標題上方一行橫排小字 */
              <p className="mb-3 flex items-center font-serif text-ink-soft lg:hidden">
                <span className="font-sans text-[0.8125rem] tracking-[0.2em] text-ink-muted">本宮宗旨</span>
                <span aria-hidden="true" className="mx-3.5 h-px w-8 bg-gold" />
                <span className="tracking-[0.6em]">{principles.join('')}</span>
              </p>
            )}
            <div className="flex items-center justify-between gap-6">
              <h2 id="intro-title" className="text-[clamp(1.5rem,2.8vw,2rem)] tracking-[0.1em]">
                本宮簡介
              </h2>
              <Link to="/about" className="text-link shrink-0">
                認識本宮
              </Link>
            </div>
            {hasRichTextContent(home.intro) && <RichText doc={home.intro} className="mt-6 max-w-[34em]" />}
            {facts.length > 0 && <InfoList className="mt-10" items={facts} />}
          </div>
        </div>
      </div>
    </section>
  )
}
