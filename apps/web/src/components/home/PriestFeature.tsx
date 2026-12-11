import { Link } from 'react-router'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import type { PriestView } from '../../lib/public-content/types'
import { richTextToPlainText } from '../../lib/rich-text/parse'
import ImageSlot from '../ui/ImageSlot'
import InfoList, { type InfoItem } from '../ui/InfoList'
import Reveal from '../ui/Reveal'
import NewWindowHint from '../ui/NewWindowHint'

/** 經歷摘要的字數上限；畫面另以 line-clamp 收成三行，這裡只避免整篇經歷都放進首頁 */
const BIO_EXCERPT_LENGTH = 120

function bioExcerpt(priest: PriestView): string {
  const text = richTextToPlainText(priest.bio)
  return text.length > BIO_EXCERPT_LENGTH ? `${text.slice(0, BIO_EXCERPT_LENGTH)}…` : text
}

/** 首頁精選道長：照片在左，右側為小標、姓名、法號宗派、經歷摘要與連結，整塊垂直置中 */
export default function PriestFeature({ priest }: { priest: PriestView }) {
  const { lineUrl } = useSiteInfo()
  const facts: InfoItem[] = []
  if (priest.daoName) facts.push({ label: '法號', value: priest.daoName })
  if (priest.lineage) facts.push({ label: '宗派', value: priest.lineage })
  const excerpt = bioExcerpt(priest)

  return (
    <section aria-labelledby="home-priest" className="bg-paper-2">
      {/* 窄螢幕明確設為單欄（minmax(0,1fr)），經歷摘要裡的長內容不會把整個 grid 撐得比螢幕寬 */}
      <div className="wrap grid grid-cols-1 gap-10 py-20 lg:grid-cols-12 lg:gap-12">
        <Reveal className="mx-auto w-full max-w-sm lg:col-span-5 lg:mx-0 lg:max-w-none">
          <ImageSlot
            image={priest.image}
            label="道長肖像"
            alt={`${priest.name}道長肖像`}
            sizes="(min-width: 1024px) 40vw, 24rem"
            className="aspect-[4/5]"
          />
        </Reveal>

        <div className="lg:col-span-6 lg:col-start-7 lg:self-center">
          <p className="tracking-[0.2em] text-ink-muted">本宮道長</p>
          <h2 id="home-priest" className="mt-2 text-[clamp(2.25rem,5vw,3.25rem)] tracking-[0.2em]">
            {priest.name}
            <span className="ml-3 text-[0.5em] tracking-[0.3em] text-ink-soft">道長</span>
          </h2>
          {facts.length > 0 && <InfoList className="mt-8" items={facts} />}
          {/* 摘要取自長文經歷，與長文一樣讓長串數字或網址斷行 */}
          <p className="mt-8 line-clamp-3 max-w-[30em] wrap-anywhere text-ink-soft">
            {excerpt || '想了解道長的經歷，或想先聊聊自己的狀況，歡迎與本宮聯繫。'}
          </p>
          <div className="mt-6 flex flex-wrap gap-x-8">
            <Link to="/about#priest" className="text-link">
              道長介紹
            </Link>
            <a href={lineUrl} target="_blank" rel="noopener noreferrer" className="text-link">
              LINE 諮詢
              <NewWindowHint />
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
