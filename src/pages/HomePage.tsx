import { getUpcomingEvents } from '../data/events'
import { usePageMeta } from '../hooks/usePageMeta'
import ContactBlock from '../components/home/ContactBlock'
import Hero from '../components/home/Hero'
import Intro from '../components/home/Intro'
import PriestFeature from '../components/home/PriestFeature'
import ServicesIndex from '../components/home/ServicesIndex'
import UpcomingEvents from '../components/home/UpcomingEvents'

export default function HomePage() {
  usePageMeta()
  const upcoming = getUpcomingEvents().slice(0, 3)

  return (
    <>
      <Hero />
      <Intro />
      <ServicesIndex />
      <UpcomingEvents events={upcoming} />
      <PriestFeature />
      <ContactBlock />
    </>
  )
}
