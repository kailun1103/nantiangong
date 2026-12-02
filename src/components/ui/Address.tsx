import { contact } from '../../data/site'

/** 大字地址，特別標出「2樓」 */
export default function Address({ className = '' }: { className?: string }) {
  return (
    <address className={`not-italic font-serif leading-snug tracking-[0.08em] ${className}`}>
      <span className="block">{contact.addressLine1}</span>
      <span className="block">
        {contact.addressLine2}
        <span className="ml-3 inline-flex translate-y-[-0.08em] items-center border border-vermilion px-2 align-middle text-[0.62em] leading-[1.6] tracking-[0.12em] text-vermilion">
          {contact.floor}
        </span>
      </span>
    </address>
  )
}
