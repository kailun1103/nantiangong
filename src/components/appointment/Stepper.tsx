import { STEPS } from './form'

export default function Stepper({ current }: { current: number }) {
  return (
    <div>
      <ol className="grid grid-cols-4 gap-2 sm:gap-4" aria-label="預約步驟">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === current ? 'step' : undefined}>
            <span aria-hidden="true" className={`block h-0.5 transition-colors duration-500 ${i <= current ? 'bg-vermilion' : 'bg-line'}`} />
            <span className={`mt-3 flex items-baseline gap-2 ${i === current ? 'text-ink' : 'text-ink-muted'}`}>
              <span className="font-serif tabular-nums">{i + 1}</span>
              <span className="hidden sm:inline">{label}</span>
              {i < current && <span className="sr-only">（已完成）</span>}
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
