import { FALLBACK } from '../../data/site'
import type { ServiceOffering, ServiceOfferings as Offerings } from '../../lib/public-content/types'
import ImageSlot from './ImageSlot'
import { Pending } from './InfoList'

/** 一格：照片 → 名稱 → 說明 → 辦理日期與費用；沒填的部分不佔位置，只有名稱時請人洽詢 */
function OfferingCard({ item, sizes }: { item: ServiceOffering; sizes: string }) {
  const facts = [
    { label: '辦理日期', value: item.when },
    { label: '費用', value: item.fee },
  ].filter((fact) => fact.value)

  return (
    <li className="flex min-w-0 flex-col border border-line">
      {item.image && <ImageSlot image={item.image} label={item.name} alt={item.name} sizes={sizes} className="aspect-[16/10]" compact />}
      <div className="flex grow flex-col px-6 py-7 lg:px-8 lg:py-8">
        <h3 className="text-[1.375rem] leading-snug tracking-[0.08em]">{item.name}</h3>
        {item.description && (
          <p className="mt-3 leading-relaxed whitespace-pre-line text-ink-soft [overflow-wrap:anywhere] [text-wrap:pretty]">{item.description}</p>
        )}
        {!item.description && facts.length === 0 && (
          <p className="mt-3">
            <Pending>{FALLBACK.info}</Pending>
          </p>
        )}
        {/* 同一排的格子高度相同，日期與費用對齊在底部 */}
        {facts.length > 0 && (
          <dl className="mt-auto pt-6">
            {facts.map((fact) => (
              <div key={fact.label} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 border-t border-line py-3 last:pb-0">
                <dt className="text-ink-muted">{fact.label}</dt>
                <dd className="[overflow-wrap:anywhere]">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </li>
  )
}

/** 服務頁一格一項的辦理項目（例如天赦日的其他補財庫法事、專項吉事的四大格） */
export default function ServiceOfferings({ offerings }: { offerings: Offerings }) {
  const { title, items } = offerings
  // 三的倍數排三欄，其他排兩欄（四格就是 2×2）
  const three = items.length % 3 === 0
  const columns = three ? 'md:grid-cols-3' : items.length > 1 ? 'sm:grid-cols-2' : ''
  const sizes = three ? '(min-width: 768px) 33vw, 100vw' : items.length > 1 ? '(min-width: 640px) 50vw, 100vw' : '100vw'

  return (
    <section aria-labelledby="service-offerings">
      <h2 id="service-offerings" className="text-[clamp(1.375rem,2.6vw,1.75rem)] tracking-[0.1em]">
        {title ?? '辦理項目'}
      </h2>
      <ul className={`mt-6 grid gap-4 md:gap-5 lg:gap-6 ${columns}`}>
        {items.map((item, index) => (
          <OfferingCard key={index} item={item} sizes={sizes} />
        ))}
      </ul>
    </section>
  )
}
