import { useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

interface Props {
  label: string
  children: ReactNode
}

export default function Expandable({ label, children }: Props) {
  const [open, setOpen] = useState(false)
  const id = useId()

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 items-center gap-1.5 text-ink-soft transition-colors hover:text-vermilion"
      >
        {open ? '收合' : label}
        <ChevronDown size={18} aria-hidden="true" className={`transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>
      <div id={id} className="expand" data-open={open} inert={!open}>
        <div>
          <div className="pt-2 pb-1">{children}</div>
        </div>
      </div>
    </div>
  )
}
