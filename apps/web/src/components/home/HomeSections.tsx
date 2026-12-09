import { useSiteInfo } from '../../hooks/useSiteInfo'
import type { HomePageData, HomeSectionType } from '../../lib/public-content/types'
import ContactBlock from './ContactBlock'
import Hero from './Hero'
import Intro from './Intro'
import PriestFeature from './PriestFeature'
import ServicesIndex from './ServicesIndex'
import UpcomingEvents from './UpcomingEvents'

export type HomeSectionsProps = HomePageData

/** 首頁區塊依首頁設定的顯示與順序輸出；官網首頁與首頁草稿預覽共用 */
export default function HomeSections({ home, services, upcomingEvents, priest }: HomeSectionsProps) {
  const { templeName } = useSiteInfo()
  const render = (section: HomeSectionType) => {
    switch (section) {
      case 'hero':
        return <Hero key={section} home={home} />
      case 'intro':
        return <Intro key={section} home={home} />
      case 'services':
        return services.length ? <ServicesIndex key={section} services={services} /> : null
      case 'events':
        return <UpcomingEvents key={section} events={upcomingEvents} />
      case 'priest':
        return priest ? <PriestFeature key={section} priest={priest} /> : null
      case 'contact':
        return <ContactBlock key={section} />
    }
  }
  return (
    <>
      {/* 主視覺隱藏時仍保留頁面主標題 */}
      {!home.sections.includes('hero') && <h1 className="sr-only">{templeName}</h1>}
      {home.sections.map(render)}
    </>
  )
}
