import { companionDeities, guardians, mainDeity } from '../data/deities'
import { FALLBACK, contact, priest, temple } from '../data/site'
import { usePageMeta } from '../hooks/usePageMeta'
import ImageSlot from '../components/ui/ImageSlot'
import InfoList, { Pending } from '../components/ui/InfoList'
import { DeityDescription } from '../components/ui/Labels'
import PageHeader from '../components/ui/PageHeader'
import Reveal from '../components/ui/Reveal'
import SectionTitle from '../components/ui/SectionTitle'
import SubNav from '../components/ui/SubNav'

const SECTIONS = [
  { id: 'history', label: '本宮沿革' },
  { id: 'main-deity', label: '主祀神明' },
  { id: 'deities', label: '陪祀神明' },
  { id: 'guardians', label: '護法將帥' },
  { id: 'priest', label: '道長介紹' },
]

export default function AboutPage() {
  usePageMeta('關於本宮', '南天宮道士壇・禾光道室主祀文衡聖帝，奉祀五尊，祖廟為台南漚汪文衡殿，屬台北正一道派。介紹陪祀神明、護法將帥與道長。')

  return (
    <>
      <PageHeader
        title="關於本宮"
        description="南天宮道士壇・禾光道室主祀文衡聖帝，祖廟為台南漚汪文衡殿，屬台北正一道派。"
      />
      <SubNav items={SECTIONS} />

      {/* 本宮沿革 */}
      <section id="history" aria-labelledby="history-title" className="wrap grid gap-12 py-20 md:py-24 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <SectionTitle id="history-title" title="本宮沿革" />
          <div className="mt-8 space-y-5 text-ink-soft">
            <p>本宮主祀文衡聖帝，共奉祀五尊，祖廟為台南漚汪文衡殿。</p>
            <p>本宮以仁、義、禮、智、信為宗旨；道長陳聖禾，法號羅迺，屬台北正一道派。</p>
            <p>更完整的沿革與歷史，{FALLBACK.info}。</p>
          </div>
        </div>
        <div className="lg:col-span-6 lg:col-start-7">
          <InfoList
            items={[
              { label: '主祀神明', value: mainDeity.name },
              { label: '奉祀', value: `${mainDeity.statueCount}尊` },
              { label: '祖廟', value: mainDeity.ancestralTemple },
              { label: '宗派', value: temple.lineage },
              { label: '宗旨', value: <span className="font-serif tracking-[0.3em]">{temple.principles.join('、')}</span> },
            ]}
          />
          <Reveal className="mt-10">
            <ImageSlot label="宮內與神壇" alt="本宮宮內與神壇" className="aspect-[16/10]" />
          </Reveal>
        </div>
      </section>

      {/* 主祀神明 */}
      <section id="main-deity" aria-labelledby="main-deity-title" className="bg-paper-2">
        <div className="wrap grid gap-10 py-20 md:py-28 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-6">
            <ImageSlot src={mainDeity.image} label={mainDeity.name} alt={`主祀神明${mainDeity.name}`} className="aspect-[4/5]" />
          </div>
          <div className="lg:col-span-2 lg:justify-self-center">
            <p className="text-ink-muted tracking-[0.2em] lg:hidden">主祀神明</p>
            <h2
              id="main-deity-title"
              className="mt-2 text-[clamp(2.5rem,7vw,4.5rem)] leading-none tracking-[0.2em] lg:vertical lg:mt-0"
            >
              {mainDeity.name}
            </h2>
          </div>
          <div className="lg:col-span-4 lg:self-end">
            <InfoList
              items={[
                { label: '奉祀', value: `${mainDeity.statueCount}尊` },
                { label: '祖廟', value: mainDeity.ancestralTemple },
              ]}
            />
            <div className="mt-6">
              <DeityDescription deity={mainDeity} />
            </div>
          </div>
        </div>
      </section>

      {/* 陪祀神明 */}
      <section id="deities" aria-labelledby="deities-title" className="wrap py-20 md:py-28">
        <SectionTitle id="deities-title" title="陪祀神明" description={`本宮陪祀${companionDeities.length}位神明。`} />
        <ul className="mt-12 border-t border-line sm:grid sm:grid-cols-3 sm:border-l">
          {companionDeities.map((d) => (
            <li
              key={d.id}
              className="grid grid-cols-[5.5rem_1fr] gap-5 border-b border-line py-5 sm:block sm:border-r sm:p-5 lg:p-7"
            >
              <ImageSlot src={d.image} label={d.name} alt={d.name} className="aspect-square sm:aspect-[4/3]" compact />
              <div className="min-w-0 sm:mt-5">
                <h3 className="text-xl tracking-[0.12em]">{d.name}</h3>
                <div className="mt-1">
                  <DeityDescription deity={d} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* 護法將帥 */}
      <section id="guardians" aria-labelledby="guardians-title" className="border-t border-line">
        <div className="wrap py-20 md:py-28">
          <SectionTitle id="guardians-title" title="護法將帥" />
          <ul className="mt-12 grid grid-cols-2 gap-x-5 gap-y-12 lg:grid-cols-4 lg:gap-x-8">
            {guardians.map((g, i) => (
              <li key={g.id} className={i % 2 === 1 ? 'lg:mt-16' : ''}>
                <ImageSlot src={g.image} label={g.name} alt={g.name} className="aspect-[3/4]" compact />
                <h3 className="mt-4 text-xl tracking-[0.12em]">{g.name}</h3>
                <div className="mt-1">
                  <DeityDescription deity={g} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 道長介紹 */}
      <section id="priest" aria-labelledby="priest-title" className="bg-paper-2">
        <div className="wrap grid gap-10 py-20 md:py-28 lg:grid-cols-12 lg:gap-12">
          <div className="mx-auto w-full max-w-sm lg:col-span-5 lg:mx-0 lg:max-w-none">
            <ImageSlot src={priest.image} label="道長肖像" alt={`${priest.name}道長肖像`} className="aspect-[4/5]" />
          </div>
          <div className="lg:col-span-6 lg:col-start-7 lg:self-center">
            <p className="text-ink-muted tracking-[0.2em]">道長介紹</p>
            <h2 id="priest-title" className="mt-2 text-[clamp(2.25rem,5vw,3.25rem)] tracking-[0.2em]">
              {priest.name}
              <span className="ml-3 text-[0.5em] tracking-[0.3em] text-ink-soft">道長</span>
            </h2>
            <InfoList
              className="mt-8"
              items={[
                { label: '法號', value: priest.daoName },
                { label: '宗派', value: priest.lineage },
                {
                  label: '經歷',
                  value: priest.bio?.length ? (
                    <div className="space-y-3">
                      {priest.bio.map((p) => (
                        <p key={p}>{p}</p>
                      ))}
                    </div>
                  ) : (
                    <Pending>{FALLBACK.info}</Pending>
                  ),
                },
              ]}
            />
            <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary mt-10">
              透過 LINE 聯繫本宮
            </a>
          </div>
        </div>
      </section>
    </>
  )
}
