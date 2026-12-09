import { useMemo } from 'react'
import { FALLBACK } from '../../data/site'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import { toChineseNumber } from '../../lib/public-content/format'
import type { AboutPageData, PriestView } from '../../lib/public-content/types'
import RichText from '../../lib/rich-text/RichText'
import { hasRichTextContent } from '../../lib/rich-text/parse'
import ImageSlot from './ImageSlot'
import InfoList, { Pending, type InfoItem } from './InfoList'
import { DeityDescription } from './Labels'
import PageHeader from './PageHeader'
import Reveal from './Reveal'
import SectionTitle from './SectionTitle'
import SubNav from './SubNav'
import NewWindowHint from './NewWindowHint'

type Props = AboutPageData

function statueText(count: number | null): string | null {
  return count ? `${count}尊` : null
}

function PriestSection({ priest, id }: { priest: PriestView; id: string }) {
  const { lineUrl } = useSiteInfo()
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="bg-paper-2">
      <div className="wrap grid gap-10 py-20 md:py-28 lg:grid-cols-12 lg:gap-12">
        <div className="mx-auto w-full max-w-sm lg:col-span-5 lg:mx-0 lg:max-w-none">
          <ImageSlot
            image={priest.image}
            label="道長肖像"
            alt={`${priest.name}道長肖像`}
            sizes="(min-width: 1024px) 40vw, 24rem"
            className="aspect-[4/5]"
          />
        </div>
        <div className="lg:col-span-6 lg:col-start-7 lg:self-center">
          <p className="text-ink-muted tracking-[0.2em]">道長介紹</p>
          <h2 id={`${id}-title`} className="mt-2 text-[clamp(2.25rem,5vw,3.25rem)] tracking-[0.2em]">
            {priest.name}
            <span className="ml-3 text-[0.5em] tracking-[0.3em] text-ink-soft">道長</span>
          </h2>
          <InfoList
            className="mt-8"
            items={[
              ...(priest.daoName ? [{ label: '法號', value: priest.daoName }] : []),
              ...(priest.lineage ? [{ label: '宗派', value: priest.lineage }] : []),
              {
                label: '經歷',
                value: hasRichTextContent(priest.bio) ? <RichText doc={priest.bio} className="space-y-3" /> : <Pending>{FALLBACK.info}</Pending>,
              },
            ]}
          />
          <a href={lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary mt-10">
            透過 LINE 聯繫本宮
            <NewWindowHint />
          </a>
        </div>
      </div>
    </section>
  )
}

/** 關於本宮：沿革、主祀、陪祀、護法、道長；官網關於頁與宮廟／神明／道長草稿預覽共用 */
export default function AboutView({ temple, deities, priests, description }: Props) {
  const site = useSiteInfo()
  const mainDeity = deities.find((d) => d.category === 'MAIN') ?? null
  const companions = deities.filter((d) => d.category === 'COMPANION')
  const guardians = deities.filter((d) => d.category === 'GUARDIAN')
  const mainName = mainDeity?.name ?? temple.mainDeity?.name ?? null
  const statueCount = mainDeity?.statueCount ?? temple.mainDeity?.statueCount ?? null
  const ancestralTemple = mainDeity?.ancestralTemple ?? temple.mainDeity?.ancestralTemple ?? null

  // 只列出有內容的段落；SubNav 依 items 訂閱捲動位置，內容不變時維持同一個陣列
  const sections = useMemo(
    () =>
      [
        { id: 'history', label: '本宮沿革', show: true },
        { id: 'main-deity', label: '主祀神明', show: Boolean(mainName) },
        { id: 'deities', label: '陪祀神明', show: companions.length > 0 },
        { id: 'guardians', label: '護法將帥', show: guardians.length > 0 },
        { id: 'priest', label: '道長介紹', show: priests.length > 0 },
      ]
        .filter((s) => s.show)
        .map(({ id, label }) => ({ id, label })),
    [mainName, companions.length, guardians.length, priests.length],
  )

  const facts: InfoItem[] = []
  if (mainName) facts.push({ label: '主祀神明', value: mainName })
  if (statueText(statueCount)) facts.push({ label: '奉祀', value: statueText(statueCount) })
  if (ancestralTemple) facts.push({ label: '祖廟', value: ancestralTemple })
  if (temple.lineage) facts.push({ label: '宗派', value: temple.lineage })
  if (temple.principles.length) {
    facts.push({ label: '宗旨', value: <span className="font-serif tracking-[0.3em]">{temple.principles.join('、')}</span> })
  }

  return (
    <>
      <PageHeader title="關於本宮" description={description} />
      <SubNav items={sections} />

      {/* 本宮沿革 */}
      <section id="history" aria-labelledby="history-title" className="wrap grid gap-12 py-20 md:py-24 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <SectionTitle id="history-title" title="本宮沿革" />
          {hasRichTextContent(temple.history) ? (
            <RichText doc={temple.history} className="mt-8 space-y-5" />
          ) : (
            <p className="mt-8 text-ink-soft">更完整的沿革與歷史，{FALLBACK.info}。</p>
          )}
        </div>
        <div className="lg:col-span-6 lg:col-start-7">
          {facts.length > 0 && <InfoList items={facts} />}
          <Reveal className="mt-10">
            <ImageSlot
              image={temple.image}
              label="宮內與神壇"
              alt={`${site.templeName}宮內與神壇`}
              sizes="(min-width: 1024px) 50vw, 100vw"
              className="aspect-[16/10]"
            />
          </Reveal>
        </div>
      </section>

      {/* 主祀神明 */}
      {mainName && (
        <section id="main-deity" aria-labelledby="main-deity-title" className="bg-paper-2">
          <div className="wrap grid gap-10 py-20 md:py-28 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-6">
              <ImageSlot
                image={mainDeity?.image}
                label={mainName}
                alt={`主祀神明${mainName}`}
                sizes="(min-width: 1024px) 50vw, 100vw"
                className="aspect-[4/5]"
              />
            </div>
            <div className="lg:col-span-2 lg:justify-self-center">
              <p className="text-ink-muted tracking-[0.2em] lg:hidden">主祀神明</p>
              <h2
                id="main-deity-title"
                className="mt-2 text-[clamp(2.5rem,7vw,4.5rem)] leading-none tracking-[0.2em] lg:vertical lg:mt-0"
              >
                {mainName}
              </h2>
            </div>
            <div className="lg:col-span-4 lg:self-end">
              <InfoList
                items={[
                  { label: '奉祀', value: statueText(statueCount) ?? <Pending>{FALLBACK.info}</Pending> },
                  { label: '祖廟', value: ancestralTemple ?? <Pending>{FALLBACK.info}</Pending> },
                ]}
              />
              <div className="mt-6">
                <DeityDescription description={mainDeity?.description ?? null} />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 陪祀神明 */}
      {companions.length > 0 && (
        <section id="deities" aria-labelledby="deities-title" className="wrap py-20 md:py-28">
          <SectionTitle id="deities-title" title="陪祀神明" description={`本宮陪祀${toChineseNumber(companions.length)}位神明。`} />
          <ul className="mt-12 border-t border-line sm:grid sm:grid-cols-3 sm:border-l">
            {companions.map((d) => (
              <li
                key={d.slug}
                className="grid grid-cols-[5.5rem_1fr] gap-5 border-b border-line py-5 sm:block sm:border-r sm:p-5 lg:p-7"
              >
                <ImageSlot
                  image={d.image}
                  label={d.name}
                  alt={d.name}
                  sizes="(min-width: 640px) 33vw, 5.5rem"
                  className="aspect-square sm:aspect-[4/3]"
                  compact
                />
                <div className="min-w-0 sm:mt-5">
                  <h3 className="text-xl tracking-[0.12em]">{d.name}</h3>
                  <div className="mt-1">
                    <DeityDescription description={d.description} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 護法將帥 */}
      {guardians.length > 0 && (
        <section id="guardians" aria-labelledby="guardians-title" className="border-t border-line">
          <div className="wrap py-20 md:py-28">
            <SectionTitle id="guardians-title" title="護法將帥" />
            <ul className="mt-12 grid grid-cols-2 gap-x-5 gap-y-12 lg:grid-cols-4 lg:gap-x-8">
              {guardians.map((g, i) => (
                <li key={g.slug} className={i % 2 === 1 ? 'lg:mt-16' : ''}>
                  <ImageSlot
                    image={g.image}
                    label={g.name}
                    alt={g.name}
                    sizes="(min-width: 1024px) 25vw, 50vw"
                    className="aspect-[3/4]"
                    compact
                  />
                  <h3 className="mt-4 text-xl tracking-[0.12em]">{g.name}</h3>
                  <div className="mt-1">
                    <DeityDescription description={g.description} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* 道長介紹：第一位使用 #priest 錨點（首頁「道長介紹」連結） */}
      {priests.map((priest, index) => (
        <PriestSection key={priest.slug} priest={priest} id={index === 0 ? 'priest' : `priest-${index + 1}`} />
      ))}
    </>
  )
}
