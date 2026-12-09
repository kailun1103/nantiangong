interface Props {
  className?: string
}

/** 宮名印「禾光道室」：右欄「禾光」、左欄「道室」，由右至左直讀 */
export default function Seal({ className = 'size-16 text-xl p-2' }: Props) {
  return (
    <span aria-hidden="true" className={`seal ${className}`}>
      <span>道</span>
      <span>禾</span>
      <span>室</span>
      <span>光</span>
    </span>
  )
}
