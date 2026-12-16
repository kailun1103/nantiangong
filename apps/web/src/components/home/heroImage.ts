import { toZoom, type PublicImage } from '../../lib/public-content/image'
import type { WideSource } from '../ui/ImageSlot'

/*
 * 首頁主視覺照片的挑圖規則（瀏覽器依 sizes 從 srcset 挑圖）。
 * 版面框寬 = 螢幕寬（100vw），高 = max(34rem, 螢幕高 − 頁首 4rem／5rem)（見 index.css 的 .hero-full）；
 * 照片以 object-fit: cover 填滿，顯示寬度 = max(框寬, 框高 × 照片寬高比)，再乘上放大倍率（scale 也會放大像素）。
 */

const round = (value: number) => Math.round(value * 100) / 100

/**
 * 寬螢幕改用 4:3 高解析橫幅的條件。橫幅只能用在寬高比 ≥ 4:3 的版面框（見 PublicImage.wideSrcSet），
 * 但媒體查詢只看得到螢幕的寬高比：
 * - 平常版面框是「螢幕寬 ×（螢幕高 − 頁首）」，比螢幕更扁，螢幕 ≥ 4:3 時版面框一定 ≥ 4:3。
 *   不在寬高比上多留餘裕（例如 1.4）：iPad 橫拿（1366×1024，剛好 4:3，扣掉頁首後約 1.42）正是需要高解析的螢幕，留餘裕會讓它退回整張圖。
 * - 螢幕很矮（手機橫拿）時版面框至少 34rem 高，螢幕再扁，版面框也可能比 4:3 窄（例如 667×375 → 667×544，約 1.23），
 *   差很多，所以另加 min-width: 47rem：34rem 高的框要 ≥ 4:3 須寬 45.3rem，再留桌機捲軸約 1rem。
 * - 剩下的落差只在「矮又接近 4:3 的視窗，文字把版面撐高」時出現，橫幅看到的範圍只比整張圖略為放大幾 %，不另外處理。
 */
export const HERO_WIDE_MEDIA = '(min-aspect-ratio: 4/3) and (min-width: 47rem)'

/** 寬螢幕用橫幅時的條件與 sizes：版面框 ≥ 4:3、橫幅 4:3，照片由寬度撐滿，顯示寬度就是 100vw（再乘上放大倍率） */
export function heroWideSource(image: PublicImage | null): WideSource {
  return { media: HERO_WIDE_MEDIA, sizes: `${round(100 * (image ? toZoom(image) : 1))}vw` }
}

/**
 * 整張圖的 sizes：只看螢幕寬高比，不分手機、平板或桌機。
 * - 螢幕很矮（< 38rem，手機橫拿）且窄於「34rem × 照片寬高比」：框高固定 34rem，照片由高度撐滿，顯示寬度是定值。
 * - 螢幕不比照片寬（螢幕寬高比 ≤ 照片寬高比，例如直拿的手機）：照片由高度撐滿，寬度 ≈ 寬高比 × (100vh − 4rem)。
 *   vh 是網址列收起時的高度，會比實際略大一點；寧可多一點也不要糊。
 * - 其他：照片由寬度撐滿，100vw。
 * 例：直式照片（2:3）在直拿的大平板（iPad Pro 1024×1366，2x）取 100vw，約 2048px，挑得到 2400 寬的整張圖；
 * 手機直拿（390×844，3x）約 520px，挑 1600 寬，不會多下載一級。橫式照片在直拿的平板則依高度取到 150vh 左右，不再只取 100vw。
 */
export function heroSizes(image: PublicImage | null): string {
  const ratio = image && image.width > 0 && image.height > 0 ? image.width / image.height : 1
  const zoom = image ? toZoom(image) : 1
  return [
    `(max-height: 38rem) and (max-width: ${round(34 * ratio)}rem) ${round(34 * ratio * zoom)}rem`,
    `(min-height: 38rem) and (max-aspect-ratio: ${Math.round(ratio * 1000)}/1000) calc(${round(100 * ratio * zoom)}vh - ${round(4 * ratio * zoom)}rem)`,
    `${round(100 * zoom)}vw`,
  ].join(', ')
}
