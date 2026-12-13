import { STEPS } from './form'

/*
 * 預約步驟列。螢幕閱讀器每一步讀「第 n 步，共 4 步：步驟名稱」，已完成與目前步驟另加說明；
 * 畫面上的數字只是視覺標示（aria-hidden），不和「第 n 步」重複讀。
 * 手機寬度放不下步驟名稱，只在視覺上隱藏（sr-only），螢幕閱讀器仍讀得到；目前步驟另由下方一行顯示。
 */
export default function Stepper({ current }: { current: number }) {
  return (
    <div>
      <ol className="grid grid-cols-4 gap-2 sm:gap-4" aria-label="預約步驟">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === current ? 'step' : undefined}>
            <span aria-hidden="true" className={`block h-0.5 transition-colors duration-500 ${i <= current ? 'bg-vermilion' : 'bg-line'}`} />
            <span className={`mt-3 flex items-baseline gap-2 ${i === current ? 'text-ink' : 'text-ink-muted'}`}>
              <span aria-hidden="true" className="font-serif tabular-nums">
                {i + 1}
              </span>
              <span className="sr-only">
                第 {i + 1} 步，共 {STEPS.length} 步：
              </span>
              <span className="sr-only sm:not-sr-only">{label}</span>
              {i < current && <span className="sr-only">（已完成）</span>}
              {i === current && <span className="sr-only">（目前步驟）</span>}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-ink-soft sm:hidden" aria-hidden="true">
        步驟 {current + 1}／{STEPS.length}　{STEPS[current]}
      </p>
    </div>
  )
}
