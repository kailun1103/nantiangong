import { useMemo, useState } from 'react'
import { FALLBACK } from '../../data/site'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import { lightboxDeities, type LightboxDeity } from '../../lib/public-content/deityLightbox'
import { statueText, toChineseNumber } from '../../lib/public-content/format'
import { splitPriestBio } from '../../lib/public-content/priestBio'
import type { AboutPageData, PriestView } from '../../lib/public-content/types'
import RichText from '../../lib/rich-text/RichText'
import { hasRichTextContent } from '../../lib/rich-text/parse'
import DeityLightbox from './DeityLightbox'
import DeityPhotoButton from './DeityPhotoButton'
import ImageSlot from './ImageSlot'
import InfoList, { Pending, type InfoItem } from './InfoList'
import { DeityDescription } from './Labels'
import { PriestIdentity, PriestLead } from './PriestIdentity'
import SectionTitle from './SectionTitle'
import SubNav from './SubNav'
import WhyVisitScroll from './WhyVisitScroll'

type Props = AboutPageData

/** 燈箱只在同一區內左右切換 */
type DeityGroup = 'main' | 'companion' | 'guardian'

const GROUP_LABELS: Record<DeityGroup, string> = {
  main: '主祀神明',
  companion: '陪祀神明',
  guardian: '護法將帥',
}

/** 燈箱關閉時的空清單；固定同一個陣列，避免每次重繪都換新 */
const NO_DEITIES: readonly LightboxDeity[] = []

/**
 * 道長介紹：照片與文字收在同一張白色卡片。
 * 手機上下排列；md 起照片在左、姓名與開場句在右，內文在下方；xl 起內文移到右欄，照片填滿左側
 */
function PriestSection({ priest, id }: { priest: PriestView; id: string }) {
  const { lead, body, signature } = splitPriestBio(priest.bio)
  const hasBody = hasRichTextContent(body)
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="grid grid-cols-1 bg-white md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:grid-cols-2 xl:grid-rows-[auto_1fr]"
    >
      {/* 經歷特別長時照片高度有上限，不會被裁成一條 */}
      <ImageSlot
        image={priest.image}
        label="道長肖像"
        alt={`${priest.name}道長肖像`}
        sizes="(min-width: 1280px) 35rem, (min-width: 768px) 40vw, 100vw"
        className="aspect-[4/5] xl:row-span-2 xl:aspect-auto xl:max-h-[60rem] xl:min-h-[36rem]"
      />
      <div className="min-w-0 px-6 pt-10 sm:px-10 md:self-center md:py-10 xl:self-start xl:pt-14 xl:pb-0">
        <PriestIdentity priest={priest} headingId={`${id}-title`} />
        {lead && (
          <div className="mt-6 border-t border-line pt-6">
            <PriestLead text={lead} />
          </div>
        )}
      </div>
      <div className="min-w-0 px-6 pt-5 pb-10 sm:px-10 md:col-span-2 md:pt-10 xl:col-span-1 xl:col-start-2 xl:pt-4 xl:pb-14">
        {/* 左右並排時內文用 16px：行數較少，左側照片才不會被拉得太窄長 */}
        {hasBody && <RichText doc={body} className="xl:text-base xl:leading-relaxed" />}
        {!hasBody && !lead && <Pending>{FALLBACK.info}</Pending>}
        {signature && <p className="mt-7 font-serif text-xl font-semibold tracking-[0.16em]">{signature}</p>}
      </div>
    </section>
  )
}

/** 關於本宮：為什麼找禾光道室（卷軸）、主祀、陪祀、護法、道長、沿革；官網關於頁與宮廟／神明／道長草稿預覽共用 */
export default function AboutView({ temple, deities, priests, description }: Props) {
  const site = useSiteInfo()
  // deities 不變時沿用同一份分組，燈箱拿到的清單也維持同一個陣列
  const { mainDeity, companions, guardians } = useMemo(
    () => ({
      mainDeity: deities.find((d) => d.category === 'MAIN') ?? null,
      companions: deities.filter((d) => d.category === 'COMPANION'),
      guardians: deities.filter((d) => d.category === 'GUARDIAN'),
    }),
    [deities],
  )
  // 各區可在燈箱內切換的神明：只含有可用照片的，順序與頁面相同
  const galleries = useMemo<Record<DeityGroup, LightboxDeity[]>>(
    () => ({
      main: lightboxDeities(mainDeity ? [mainDeity] : []),
      companion: lightboxDeities(companions),
      guardian: lightboxDeities(guardians),
    }),
    [mainDeity, companions, guardians],
  )
  const [viewer, setViewer] = useState<{ group: DeityGroup; index: number } | null>(null)
  const openViewer = (group: DeityGroup, slug: string) => {
    const index = galleries[group].findIndex((d) => d.slug === slug)
    if (index >= 0) setViewer({ group, index })
  }
  const mainName = mainDeity?.name ?? temple.mainDeity?.name ?? null
  const statueCount = mainDeity?.statueCount ?? temple.mainDeity?.statueCount ?? null
  const ancestralTemple = mainDeity?.ancestralTemple ?? temple.mainDeity?.ancestralTemple ?? null

  // 只列出有內容的段落；SubNav 依 items 訂閱捲動位置，內容不變時維持同一個陣列
  const sections = useMemo(
    () =>
      [
        { id: 'main-deity', label: '主祀神明', show: Boolean(mainName) },
        { id: 'deities', label: '陪祀神明', show: companions.length > 0 },
        { id: 'guardians', label: '護法將帥', show: guardians.length > 0 },
        { id: 'priest', label: '道長介紹', show: priests.length > 0 },
        { id: 'history', label: '本宮沿革', show: true },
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
      {/* 進頁先回答「為什麼找禾光道室」，段落導覽緊接在下方 */}
      <WhyVisitScroll />
      <SubNav items={sections} />

      {/* 主祀神明。窄螢幕明確設為單欄（minmax(0,1fr)），長內容不會把整個 grid 撐得比螢幕寬；道長介紹、沿革同 */}
      {mainName && (
        <section id="main-deity" aria-labelledby="main-deity-title" className="bg-paper-2">
          {/* 照片在左；標題、介紹、奉祀與祖廟排成同一欄，對齊照片的垂直中線 */}
          <div className="wrap grid grid-cols-1 gap-10 py-20 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5">
              {mainDeity ? (
                <DeityPhotoButton
                  deity={mainDeity}
                  alt={`主祀神明${mainName}`}
                  sizes="(min-width: 1024px) 40vw, 100vw"
                  className="aspect-[4/5]"
                  onOpen={() => openViewer('main', mainDeity.slug)}
                />
              ) : (
                // 名稱只來自宮廟設定（沒有主祀神明資料）時沒有照片可放大，維持佔位圖
                <ImageSlot label={mainName} alt={`主祀神明${mainName}`} sizes="(min-width: 1024px) 40vw, 100vw" className="aspect-[4/5]" />
              )}
            </div>
            <div className="lg:col-span-6 lg:col-start-7 lg:self-center">
              <p className="text-ink-muted tracking-[0.2em]">主祀神明</p>
              <h2 id="main-deity-title" className="mt-2 text-[clamp(2.5rem,5vw,3.5rem)] leading-tight tracking-[0.2em]">
                {mainName}
              </h2>
              <span aria-hidden="true" className="mt-7 mb-8 block h-0.5 w-12 bg-vermilion" />
              <DeityDescription description={mainDeity?.description ?? null} lead />
              <InfoList
                className="mt-8"
                narrow
                items={[
                  { label: '奉祀', value: statueText(statueCount) ?? <Pending>{FALLBACK.info}</Pending> },
                  { label: '祖廟', value: ancestralTemple ?? <Pending>{FALLBACK.info}</Pending> },
                ]}
              />
            </div>
          </div>
        </section>
      )}

      {/* 陪祀神明 */}
      {companions.length > 0 && (
        <section id="deities" aria-labelledby="deities-title" className="wrap py-20">
          <SectionTitle id="deities-title" title="陪祀神明" description={`本宮陪祀${toChineseNumber(companions.length)}位神明。`} />
          {/*
            照片在上、文字在下的細線格線：神像多為直立，照片用 4:5 才不會切掉頭冠；手機也排兩欄讓照片夠大。
            每格自帶右、下邊線，最後一列不滿時空位不畫線，每一格仍是封閉的方框。
            900px 起排三欄：900–1023 若仍排兩欄，照片比桌面版還大（1000px 寬時約 26×33rem，桌面約 20×25rem），一張就佔掉大半個畫面。
            照片寬度：桌面約 20rem（容器 76rem、左右各 2.5rem，三欄扣內距）；900 起三欄約 26–27vw；900 以下兩欄約 38–43vw
          */}
          <ul className="mt-12 grid grid-cols-2 border-t border-l border-line min-[900px]:grid-cols-3">
            {companions.map((d) => (
              <li key={d.slug} className="border-r border-b border-line p-3 sm:p-5 lg:p-7">
                <DeityPhotoButton
                  deity={d}
                  sizes="(min-width: 1216px) 20rem, (min-width: 900px) 27vw, 43vw"
                  className="aspect-[4/5]"
                  compact
                  onOpen={() => openViewer('companion', d.slug)}
                />
                <h3 className="mt-3 text-lg tracking-[0.12em] sm:mt-5 sm:text-xl">{d.name}</h3>
                {/* 手機兩欄的欄寬較窄，介紹字級略小 */}
                <div className="mt-1 max-sm:text-[0.9375rem]">
                  <DeityDescription description={d.description} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 護法將帥 */}
      {guardians.length > 0 && (
        <section id="guardians" aria-labelledby="guardians-title" className="border-t border-line">
          <div className="wrap py-20">
            <SectionTitle id="guardians-title" title="護法將帥" />
            <ul className="mt-12 grid grid-cols-2 gap-x-5 gap-y-12 lg:grid-cols-4 lg:gap-x-8">
              {guardians.map((g, i) => (
                <li key={g.slug} className={i % 2 === 1 ? 'lg:mt-16' : ''}>
                  <DeityPhotoButton
                    deity={g}
                    sizes="(min-width: 1024px) 25vw, 50vw"
                    className="aspect-[3/4]"
                    compact
                    onOpen={() => openViewer('guardian', g.slug)}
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

      {/* 道長介紹：所有道長共用一個底色區塊，每位一張卡片；第一位使用 #priest 錨點（首頁「道長介紹」連結） */}
      {priests.length > 0 && (
        <div className="bg-paper-2">
          <div className="wrap space-y-10 py-16 lg:py-20">
            {priests.map((priest, index) => (
              <PriestSection key={priest.slug} priest={priest} id={index === 0 ? 'priest' : `priest-${index + 1}`} />
            ))}
          </div>
        </div>
      )}

      {/* 本宮沿革：放在最後。一句話介紹、沿革全文與宮內照片（後台沒放照片時不顯示佔位圖） */}
      <section id="history" aria-labelledby="history-title" className="wrap grid grid-cols-1 gap-12 py-20 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <SectionTitle id="history-title" title="本宮沿革" description={description} />
          {hasRichTextContent(temple.history) ? (
            <RichText doc={temple.history} className="mt-8 space-y-5" />
          ) : (
            <p className="mt-8 text-ink-soft">更完整的沿革與歷史，{FALLBACK.info}。</p>
          )}
        </div>
        {(temple.image || facts.length > 0) && (
          <div className="space-y-10 lg:col-span-6 lg:col-start-7">
            {temple.image && (
              <ImageSlot
                image={temple.image}
                label="宮內與神壇"
                alt={`${site.templeName}宮內與神壇`}
                sizes="(min-width: 1024px) 50vw, 100vw"
                className="aspect-[4/3]"
              />
            )}
            {facts.length > 0 && <InfoList items={facts} />}
          </div>
        )}
      </section>

      {/* 神明照片燈箱：整頁共用一個，只在點開的那一區內切換 */}
      <DeityLightbox
        deities={viewer ? galleries[viewer.group] : NO_DEITIES}
        index={viewer?.index ?? null}
        onChange={(index) => setViewer((current) => (index === null || !current ? null : { group: current.group, index }))}
        groupLabel={viewer ? GROUP_LABELS[viewer.group] : ''}
      />
    </>
  )
}
