import { useEffect, useState } from 'react'

interface Props {
  items: { id: string; label: string }[]
}

/** 頁內段落導覽，捲動時標示目前段落 */
export default function SubNav({ items }: Props) {
  const [active, setActive] = useState(items[0]?.id)

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActive(visible[0].target.id)
      },
      { rootMargin: '-30% 0px -60% 0px' },
    )
    items.forEach(({ id }) => {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [items])

  return (
    <nav aria-label="本頁段落" className="subnav sticky z-30 border-y border-line bg-paper">
      <ul className="wrap no-scrollbar flex gap-7 overflow-x-auto">
        {items.map((item) => (
          <li key={item.id} className="shrink-0">
            <a
              href={`#${item.id}`}
              aria-current={active === item.id ? 'location' : undefined}
              className={`inline-flex min-h-12 items-center border-b-2 tracking-[0.12em] transition-colors ${
                active === item.id ? 'border-vermilion text-vermilion' : 'border-transparent text-ink-soft hover:text-ink'
              }`}
            >
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
