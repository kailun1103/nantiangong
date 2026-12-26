import { Link } from 'react-router'
import { CalendarCheck } from 'lucide-react'
import { delay } from '../../lib/motion'
import { toChineseNumber } from '../../lib/public-content/format'
import type { ServicesBanner } from '../../lib/public-content/types'
import ImageSlot from './ImageSlot'
import PageHeader from './PageHeader'

interface Props {
  banner: ServicesBanner
  /** 已發布的服務數量，用在預設說明；草稿預覽不提供 */
  count?: number
  /** 標題層級；草稿預覽和其他頁面內容排在一起時用 2 */
  level?: 1 | 2
}

/**
 * 服務項目頁的頁首：有照片時是深色橫幅（電腦文字在左、照片在右；手機照片在上、文字在下，不蓋住照片主體），
 * 沒有照片時維持一般標題。照片與說明在後台「網站資訊與 SEO」的「服務項目頁橫幅」修改。
 */
export default function ServicesHeader({ banner, count = 0, level = 1 }: Props) {
  const Heading = level === 1 ? 'h1' : 'h2'
  const text =
    banner.text ?? `${count ? `以下${toChineseNumber(count)}項服務` : '服務'}的辦理方式、日期與費用，都可以先透過官方 LINE 或電話詢問。`
  const booking = (
    <Link to="/appointment" className="btn btn-primary min-w-44 max-sm:w-full">
      <CalendarCheck size={19} aria-hidden="true" />
      立即預約
    </Link>
  )

  if (!banner.image) {
    return (
      <PageHeader title="服務項目" level={level} description={<span className="whitespace-pre-line">{text}</span>}>
        <div className="hero-rise mt-8" style={delay(200)}>
          {booking}
        </div>
      </PageHeader>
    )
  }

  return (
    <section aria-labelledby="services-title" className="page-banner">
      <div className="page-banner-photo">
        <ImageSlot image={banner.image} label="服務項目" alt="" sizes="(min-width: 48rem) 60vw, 100vw" className="h-full" priority compact />
      </div>
      <div className="wrap relative pt-7 pb-10 md:py-14">
        <Heading id="services-title" className="hero-rise text-[clamp(2.25rem,6vw,3.75rem)] leading-tight tracking-[0.12em]">
          服務項目
        </Heading>
        <span aria-hidden="true" className="hero-rise mt-5 block h-px w-12 bg-gold md:mt-6" style={delay(100)} />
        <p
          className="hero-rise mt-5 max-w-[24em] text-lg break-words md:max-w-[16em] lg:max-w-[22em] leading-relaxed text-pretty whitespace-pre-line text-paper/85 md:mt-6"
          style={delay(200)}
        >
          {text}
        </p>
        <div className="hero-rise mt-7 md:mt-8" style={delay(300)}>
          {booking}
        </div>
      </div>
    </section>
  )
}
