import { Link } from 'react-router'
import { MessageCircle } from 'lucide-react'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import { priestBioExcerpt, splitPriestBio } from '../../lib/public-content/priestBio'
import type { PriestView } from '../../lib/public-content/types'
import ImageSlot from '../ui/ImageSlot'
import NewWindowHint from '../ui/NewWindowHint'
import { PriestIdentity, PriestLead } from '../ui/PriestIdentity'
import Reveal from '../ui/Reveal'

/** 首頁精選道長：照片與文字收在同一張白色卡片；右側為姓名、法號宗派、經歷開場句與按鈕 */
export default function PriestFeature({ priest }: { priest: PriestView }) {
  const { lineUrl } = useSiteInfo()
  const { lead } = splitPriestBio(priest.bio)

  return (
    <section aria-labelledby="home-priest" className="bg-paper-2">
      <div className="wrap py-16 lg:py-20">
        {/* 窄螢幕明確設為單欄（minmax(0,1fr)），長內容不會把整個 grid 撐得比螢幕寬；md 以上照片填滿卡片左側 */}
        <Reveal className="grid grid-cols-1 bg-white md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <ImageSlot
            image={priest.image}
            label="道長肖像"
            alt={`${priest.name}道長肖像`}
            sizes="(min-width: 1216px) 28rem, (min-width: 768px) 40vw, 100vw"
            className="aspect-[4/5] md:aspect-auto md:min-h-[28rem] lg:min-h-[33.75rem]"
          />
          <div className="min-w-0 px-6 py-10 sm:px-10 md:self-center lg:px-[4.75rem]">
            <PriestIdentity priest={priest} headingId="home-priest" />
            <div className="mt-7 border-t border-line pt-7">
              {lead ? (
                <PriestLead text={lead} />
              ) : (
                // 摘要取自長文經歷，與長文一樣讓長串數字或網址斷行
                <p className="line-clamp-3 max-w-[30em] wrap-anywhere text-ink-soft">
                  {priestBioExcerpt(priest.bio) || '想了解道長的經歷，或想先聊聊自己的狀況，歡迎與本宮聯繫。'}
                </p>
              )}
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3">
              <a href={lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
                <MessageCircle size={19} aria-hidden="true" />
                LINE 諮詢
                <NewWindowHint />
              </a>
              <Link to="/about#priest" className="text-link">
                道長介紹
              </Link>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
