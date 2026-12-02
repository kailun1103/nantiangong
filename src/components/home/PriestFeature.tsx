import { Link } from 'react-router'
import { contact, priest } from '../../data/site'
import ImageSlot from '../ui/ImageSlot'
import InfoList from '../ui/InfoList'
import Reveal from '../ui/Reveal'

export default function PriestFeature() {
  return (
    <section aria-labelledby="home-priest" className="bg-paper-2">
      <div className="wrap grid gap-10 py-20 md:py-28 lg:grid-cols-12 lg:items-end lg:gap-12">
        <Reveal className="mx-auto w-full max-w-sm lg:col-span-5 lg:mx-0 lg:max-w-none">
          <ImageSlot src={priest.image} label="道長肖像" alt={`${priest.name}道長肖像`} className="aspect-[4/5]" />
        </Reveal>

        <h2
          id="home-priest"
          className="text-[clamp(2rem,5vw,3.25rem)] leading-none tracking-[0.2em] lg:vertical lg:col-span-2 lg:self-start lg:justify-self-center"
        >
          {priest.name}
          <span className="ml-3 text-[0.5em] tracking-[0.3em] text-ink-soft lg:ml-0 lg:mt-4">道長</span>
        </h2>

        <div className="lg:col-span-5">
          <InfoList
            items={[
              { label: '法號', value: priest.daoName },
              { label: '宗派', value: priest.lineage },
            ]}
          />
          <p className="mt-8 max-w-[30em] text-ink-soft">想了解道長的經歷，或想先聊聊自己的狀況，歡迎與本宮聯繫。</p>
          <div className="mt-6 flex flex-wrap gap-x-8">
            <Link to="/about#priest" className="text-link">
              道長介紹
            </Link>
            <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="text-link">
              LINE 諮詢
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
