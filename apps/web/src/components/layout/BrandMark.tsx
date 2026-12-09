import { useOptionalPublicSite } from '../../hooks/useSiteInfo'
import Seal from '../ui/Seal'

/** 宮名在「・」處分成兩行（南天宮道士壇／禾光道室）；沒有「・」時單行顯示 */
function splitBrandName(name: string): [string, string] {
  const index = name.indexOf('・')
  if (index <= 0) return [name, '']
  return [name.slice(0, index), name.slice(index + 1)]
}

/** 文字標誌：宮名印 + 已發布的宮名；網站資料無法取得（錯誤畫面）時只顯示印記 */
export default function BrandMark() {
  const site = useOptionalPublicSite()
  const [first, second] = splitBrandName(site?.info.templeName ?? '')

  return (
    <span className="flex items-center gap-3">
      <Seal className="size-10 p-1 text-[0.8125rem]" />
      {first && (
        <span className="flex flex-col leading-tight">
          <span className="font-serif text-[1.0625rem] font-semibold tracking-[0.14em]">{first}</span>
          {second && <span className="mt-0.5 text-[0.8125rem] tracking-[0.42em] text-ink-muted">{second}</span>}
        </span>
      )}
    </span>
  )
}
