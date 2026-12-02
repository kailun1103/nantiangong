import { Link } from 'react-router'
import { MessageCircle } from 'lucide-react'
import { contact } from '../../data/site'
import { delay } from '../../lib/motion'
import ImageSlot from '../ui/ImageSlot'
import Seal from '../ui/Seal'

/**
 * 主視覺：宮名直書如匾額，宮名印落款。
 * 手機：宮名在右、標語在左；桌機：照片在左、宮名與行動按鈕在右。
 */
export default function Hero() {
  return (
    <section aria-labelledby="hero-title" className="wrap pt-8 pb-16 md:pt-12 lg:pt-14 lg:pb-28">
      <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="lg:order-2 lg:col-span-4 lg:flex lg:flex-col lg:justify-between">
          <div className="flex flex-row-reverse items-end justify-between gap-5 lg:flex-col lg:items-start lg:gap-10">
            <div className="flex shrink-0 items-end gap-3 lg:gap-4">
              <Seal className="hero-rise size-11 p-1 text-sm lg:size-14 lg:p-1.5 lg:text-lg" />
              <h1 id="hero-title" className="hero-ink flex flex-row-reverse items-start gap-3 font-serif lg:gap-4" style={delay(100)}>
                <span className="vertical text-[clamp(2.75rem,10vw,5.75rem)] leading-none font-semibold tracking-[0.16em]">南天宮</span>
                <span className="vertical text-[clamp(1.0625rem,2.8vw,1.375rem)] leading-none font-medium tracking-[0.32em] text-ink-soft">
                  道士壇・禾光道室
                </span>
              </h1>
            </div>

            <div className="min-w-0 pb-1">
              <p className="hero-rise font-serif text-[clamp(1.125rem,3.2vw,1.625rem)] leading-relaxed tracking-[0.04em] sm:tracking-[0.08em]" style={delay(700)}>
                守仁義禮智信，
                <br />
                在日常裡安頓身心。
              </p>
              <p className="hero-rise mt-4 text-ink-soft" style={delay(820)}>
                主祀文衡聖帝。補運祭改、命盤論事等服務，歡迎先透過 LINE 洽詢。
              </p>
            </div>
          </div>

          <div className="hero-rise mt-8 flex flex-wrap items-center gap-x-8 gap-y-3 lg:mt-10" style={delay(940)}>
            <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary grow sm:grow-0">
              <MessageCircle size={19} aria-hidden="true" />
              LINE 諮詢
            </a>
            <Link to="/services" className="text-link">
              服務項目
            </Link>
          </div>
        </div>

        <div className="-mx-5 overflow-hidden md:mx-0 lg:order-1 lg:col-span-8">
          <div className="hero-image">
            <ImageSlot label="宮廟外觀" alt="南天宮道士壇・禾光道室外觀" className="aspect-[4/3] lg:aspect-[5/4]" priority />
          </div>
        </div>
      </div>
    </section>
  )
}
