import { HERO_FULL_WIDTHS, HERO_WIDE_ASPECT, HERO_WIDE_WIDTHS, heroFocalKey, heroVariantName } from '../../content/public-image'

// 首頁主視覺高解析版的產生規則（純計算，不碰檔案）。規則說明見 content/public-image.ts；
// 預覽站的本機腳本照同一套算法產生，數字要完全一致

// WebP 單邊上限；超過的規格無法編碼，直接略過
export const WEBP_MAX_DIMENSION = 16383

export interface HeroCrop {
  left: number
  top: number
  width: number
  height: number
}

export interface HeroVariantSpec {
  // hero-0380-3840（橫幅）或 hero-full-2400（整張圖）
  variant: string
  width: number
  // 預期輸出高度：橫幅為 round(寬 × 3/4)；整張圖依原圖比例四捨五入（實際尺寸以 Sharp 輸出為準）
  height: number
  // 橫幅在原檔（已依 EXIF 方向轉正）上的裁切框；整張圖為 null
  crop: HeroCrop | null
}

export interface HeroPlanInput {
  // 原檔尺寸（已依 EXIF 方向轉正）
  width: number
  height: number
  focalY: number
  // 一般衍生圖（w400…w2400）中最寬的寬度
  largestVariantWidth: number
}

export interface HeroPlan {
  focalKey: string
  variants: HeroVariantSpec[]
}

export function planHeroVariants(input: HeroPlanInput): HeroPlan {
  const focalKey = heroFocalKey(input.focalY)
  const width = Math.round(input.width)
  const height = Math.round(input.height)
  if (!(width > 0 && height > 0)) return { focalKey, variants: [] }
  const largestWideWidth = HERO_WIDE_WIDTHS[HERO_WIDE_WIDTHS.length - 1]
  const wideWidths: number[] = HERO_WIDE_WIDTHS.filter((item) => item < width)
  if (width > largestWideWidth) wideWidths.push(width)

  const variants: HeroVariantSpec[] = []
  const full = (target: number): HeroVariantSpec => ({
    variant: heroVariantName('full', target),
    width: target,
    height: Math.max(1, Math.round((height * target) / width)),
    crop: null,
  })

  if (width / height < HERO_WIDE_ASPECT) {
    // 直式或接近方形：取全寬、依焦點（四捨五入後的值）裁成 4:3 橫幅
    const fy = Number(focalKey) / 1000
    const bandHeight = Math.round((width * 3) / 4)
    const top = Math.round((height - bandHeight) * fy)
    const crop: HeroCrop = { left: 0, top, width, height: bandHeight }
    const bandWidths = wideWidths.length > 0 ? wideWidths : [width]
    for (const target of bandWidths) {
      variants.push({ variant: heroVariantName(focalKey, target), width: target, height: Math.round((target * 3) / 4), crop })
    }
    for (const target of HERO_FULL_WIDTHS) {
      if (input.largestVariantWidth < target && target < width) variants.push(full(target))
    }
  } else {
    // 橫式：不裁，整張圖做高解析版
    for (const target of wideWidths) variants.push(full(target))
  }
  return { focalKey, variants: variants.filter((item) => item.width <= WEBP_MAX_DIMENSION && item.height <= WEBP_MAX_DIMENSION) }
}
