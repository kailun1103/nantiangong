import { Link } from 'react-router'
import { temple } from '../../data/site'
import ImageSlot from '../ui/ImageSlot'
import InfoList from '../ui/InfoList'
import Reveal from '../ui/Reveal'

export default function Intro() {
  return (
    <section aria-labelledby="intro-title" className="border-t border-line">
      <div className="wrap py-20 md:py-28 lg:py-32">
        <div className="max-w-4xl">
          <h2 id="intro-title" className="flex justify-between font-serif text-[clamp(2.5rem,8vw,4.5rem)] leading-none font-medium tracking-normal">
            <span className="sr-only">本宮宗旨：</span>
            {temple.principles.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </h2>
          <p className="mt-5 text-ink-muted tracking-[0.2em]">本宮宗旨</p>
        </div>

        <div className="mt-16 grid gap-12 md:mt-20 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-5">
            <ImageSlot label="宮內與神壇" alt="本宮宮內與神壇" className="aspect-[4/3] lg:aspect-[4/5]" />
          </Reveal>

          <div className="lg:col-span-6 lg:col-start-7 lg:self-end">
            <h3 className="text-[clamp(1.5rem,2.8vw,2rem)] tracking-[0.1em]">本宮簡介</h3>
            <p className="mt-6 max-w-[34em] text-ink-soft">
              南天宮道士壇・禾光道室主祀文衡聖帝，共奉祀五尊，祖廟為台南漚汪文衡殿。本宮以仁、義、禮、智、信為宗旨，道長陳聖禾屬台北正一道派。
            </p>
            <InfoList
              className="mt-10"
              items={[
                { label: '主祀', value: '文衡聖帝（奉祀五尊）' },
                { label: '祖廟', value: '台南漚汪文衡殿' },
                { label: '宗派', value: temple.lineage },
              ]}
            />
            <Link to="/about" className="text-link mt-8">
              認識本宮
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
