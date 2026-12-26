import { useSiteInfo } from '../../hooks/useSiteInfo'

interface Props {
  className?: string
  /** 樓層框線與字的顏色；深色底上需要另外指定 */
  floorClassName?: string
}

/** 大字地址，樓層另外標出（例如「2樓」） */
export default function Address({ className = '', floorClassName = 'border-vermilion text-vermilion' }: Props) {
  const contact = useSiteInfo()
  return (
    <address className={`not-italic font-serif leading-snug tracking-[0.08em] ${className}`}>
      <span className="block">{contact.addressLine1}</span>
      <span className="block">
        {contact.addressLine2}
        {contact.floor && (
          <span
            className={`ml-3 inline-flex translate-y-[-0.08em] items-center border px-2 align-middle text-[0.62em] leading-[1.6] tracking-[0.12em] ${floorClassName}`}
          >
            {contact.floor}
          </span>
        )}
      </span>
    </address>
  )
}
