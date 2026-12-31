import type { PriestView } from '../../lib/public-content/types'
import { toPhrases } from '../../lib/phrases'

/** 道長姓名、法號與宗派；首頁與關於頁的道長卡片共用。法號、宗派未填時不顯示該項 */
export function PriestIdentity({ priest, headingId }: { priest: PriestView; headingId: string }) {
  const facts = [
    { label: '法號', value: priest.daoName },
    { label: '宗派', value: priest.lineage },
  ].filter((fact) => fact.value)

  return (
    <>
      <h2 id={headingId} className="text-[clamp(2.25rem,4vw,2.875rem)] leading-tight tracking-[0.14em]">
        {priest.name}
        <span className="ml-3 text-[1.125rem] font-medium tracking-[0.3em] text-ink-soft">道長</span>
      </h2>
      {facts.length > 0 && (
        <dl className="mt-5 flex flex-wrap gap-y-3">
          {facts.map((fact) => (
            <div key={fact.label} className="mr-4 min-w-0 border-r border-line-strong pr-4 last:mr-0 last:border-r-0 last:pr-0 sm:mr-7 sm:pr-7">
              <dt className="text-[1.0625rem] leading-normal font-medium tracking-[0.16em] text-vermilion">{fact.label}</dt>
              <dd className="font-serif text-[1.375rem] leading-normal font-semibold tracking-[0.08em] wrap-anywhere sm:text-[1.75rem]">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}

/** 經歷的開場句：依句讀換行，不會把詞拆開 */
export function PriestLead({ text }: { text: string }) {
  return (
    <p className="font-serif text-[clamp(1.25rem,5.8vw,1.375rem)] md:text-[clamp(1.375rem,2.4vw,1.75rem)] leading-[1.65] font-semibold tracking-[0.04em]">
      {toPhrases(text).map((phrase, index) => (
        <span key={index} className="inline-block">
          {phrase}
        </span>
      ))}
    </p>
  )
}
