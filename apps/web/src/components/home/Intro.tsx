import { Link } from 'react-router'
import { usePublicSite } from '../../hooks/useSiteInfo'
import type { HomeView } from '../../lib/public-content/types'
import RichText from '../../lib/rich-text/RichText'
import { hasRichTextContent } from '../../lib/rich-text/parse'
import ImageSlot from '../ui/ImageSlot'
import InfoList, { type InfoItem } from '../ui/InfoList'
import Reveal from '../ui/Reveal'

/** 宗旨與本宮簡介：宗旨、主祀、祖廟、宗派引用宮廟資料，簡介文字來自首頁設定 */
export default function Intro({ home }: { home: HomeView }) {
  const { info, temple } = usePublicSite()
  const mainDeity = temple.mainDeity
  const facts: InfoItem[] = []
  if (mainDeity) {
    facts.push({ label: '主祀', value: mainDeity.statueCount ? `${mainDeity.name}（奉祀${mainDeity.statueCount}尊）` : mainDeity.name })
    if (mainDeity.ancestralTemple) facts.push({ label: '祖廟', value: mainDeity.ancestralTemple })
  }
  if (temple.lineage) facts.push({ label: '宗派', value: temple.lineage })

  return (
    <section aria-labelledby="intro-title" className="border-t border-line">
      <div className="wrap py-20 md:py-28 lg:py-32">
        {temple.principles.length > 0 ? (
          <div className="max-w-4xl">
            <h2 id="intro-title" className="flex justify-between font-serif text-[clamp(2.5rem,8vw,4.5rem)] leading-none font-medium tracking-normal">
              <span className="sr-only">本宮宗旨：</span>
              {temple.principles.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </h2>
            <p className="mt-5 text-ink-muted tracking-[0.2em]">本宮宗旨</p>
          </div>
        ) : (
          <h2 id="intro-title" className="sr-only">
            認識本宮
          </h2>
        )}

        <div className="mt-16 grid gap-12 md:mt-20 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-5">
            <ImageSlot
              image={home.interiorImage}
              label="宮內與神壇"
              alt={`${info.templeName}宮內與神壇`}
              sizes="(min-width: 1024px) 40vw, 100vw"
              className="aspect-[4/3] lg:aspect-[4/5]"
            />
          </Reveal>

          <div className="lg:col-span-6 lg:col-start-7 lg:self-end">
            <h3 className="text-[clamp(1.5rem,2.8vw,2rem)] tracking-[0.1em]">本宮簡介</h3>
            {hasRichTextContent(home.intro) && <RichText doc={home.intro} className="mt-6 max-w-[34em]" />}
            {facts.length > 0 && <InfoList className="mt-10" items={facts} />}
            <Link to="/about" className="text-link mt-8">
              認識本宮
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
