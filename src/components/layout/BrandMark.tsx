import Seal from '../ui/Seal'

/** 暫用文字標誌：宮名印 + 宮名 */
export default function BrandMark() {
  return (
    <span className="flex items-center gap-3">
      <Seal className="size-10 p-1 text-[0.8125rem]" />
      <span className="flex flex-col leading-tight">
        <span className="font-serif text-[1.0625rem] font-semibold tracking-[0.14em]">南天宮道士壇</span>
        <span className="mt-0.5 text-[0.8125rem] tracking-[0.42em] text-ink-muted">禾光道室</span>
      </span>
    </span>
  )
}
