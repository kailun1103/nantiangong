import { describe, expect, it } from 'vitest'
import { planHeroVariants } from './hero-variant-plan'

function summary(input: Parameters<typeof planHeroVariants>[0]): Array<[string, number, number]> {
  return planHeroVariants(input).variants.map((item) => [item.variant, item.width, item.height])
}

describe('planHeroVariants', () => {
  it('5046×7572 直式、focalY 0.38：取全寬裁成 4:3（高 3785、上緣 1439），做 1920／2880／3840 與原寬，再加 hero-full-2400', () => {
    const plan = planHeroVariants({ width: 5046, height: 7572, focalY: 0.38, largestVariantWidth: 1599 })
    expect(plan.focalKey).toBe('0380')
    // Math.round(5046 × 3 / 4) = Math.round(3784.5) = 3785；Math.round((7572 − 3785) × 0.38) = Math.round(1439.06) = 1439
    const crop = { left: 0, top: 1439, width: 5046, height: 3785 }
    expect(plan.variants).toEqual([
      { variant: 'hero-0380-1920', width: 1920, height: 1440, crop },
      { variant: 'hero-0380-2880', width: 2880, height: 2160, crop },
      { variant: 'hero-0380-3840', width: 3840, height: 2880, crop },
      { variant: 'hero-0380-5046', width: 5046, height: 3785, crop },
      // 一般衍生圖最寬 1599 < 2400 < 5046；高 = round(7572 × 2400 / 5046) = 3601
      { variant: 'hero-full-2400', width: 2400, height: 3601, crop: null },
    ])
  })

  it('焦點先四捨五入成名稱用的四位數再計算裁切位置；0 與 1 貼齊上下緣', () => {
    const base = { width: 3000, height: 4000, largestVariantWidth: 1800 }
    // 0.3804 → '0380' → 以 0.38 計算：round((4000 − 2250) × 0.38) = 665
    const rounded = planHeroVariants({ ...base, focalY: 0.3804 })
    expect(rounded.focalKey).toBe('0380')
    expect(rounded.variants[0]?.crop).toEqual({ left: 0, top: 665, width: 3000, height: 2250 })
    expect(planHeroVariants({ ...base, focalY: 0 }).variants[0]?.crop?.top).toBe(0)
    const bottom = planHeroVariants({ ...base, focalY: 1 })
    expect(bottom.focalKey).toBe('1000')
    expect(bottom.variants[0]?.crop?.top).toBe(4000 - 2250)
  })

  it('手機直式 3024×4032：橫幅 1920、2880（不放大、原寬不超過 3840 不另做），加 hero-full-2400', () => {
    expect(summary({ width: 3024, height: 4032, focalY: 0.5, largestVariantWidth: 1800 })).toEqual([
      ['hero-0500-1920', 1920, 1440],
      ['hero-0500-2880', 2880, 2160],
      ['hero-full-2400', 2400, 3200],
    ])
  })

  it('原圖寬剛好 3840：只做比原寬小的 1920、2880，不另做原寬', () => {
    expect(summary({ width: 3840, height: 5760, focalY: 0.5, largestVariantWidth: 1600 })).toEqual([
      ['hero-0500-1920', 1920, 1440],
      ['hero-0500-2880', 2880, 2160],
      ['hero-full-2400', 2400, 3600],
    ])
  })

  it('寬度不超過 1920 的直式小圖：只做一張原寬橫幅，不做 hero-full', () => {
    const plan = planHeroVariants({ width: 1200, height: 1800, focalY: 0.5, largestVariantWidth: 1200 })
    expect(plan.variants).toEqual([{ variant: 'hero-0500-1200', width: 1200, height: 900, crop: { left: 0, top: 450, width: 1200, height: 900 } }])
    expect(summary({ width: 1920, height: 2560, focalY: 0.5, largestVariantWidth: 1800 })).toEqual([['hero-0500-1920', 1920, 1440]])
  })

  it('接近方形（比 4:3 窄）也裁橫幅；一般衍生圖已有 2400 寬時不做 hero-full-2400', () => {
    const plan = planHeroVariants({ width: 3000, height: 2400, focalY: 0.5, largestVariantWidth: 2400 })
    expect(plan.variants.map((item) => item.variant)).toEqual(['hero-0500-1920', 'hero-0500-2880'])
    expect(plan.variants[0]?.crop).toEqual({ left: 0, top: 75, width: 3000, height: 2250 })
  })

  it('橫式（≥ 4:3）不裁：整張圖做 1920／2880／3840，原寬超過 3840 時加原寬', () => {
    expect(summary({ width: 6000, height: 4000, focalY: 0.38, largestVariantWidth: 2400 })).toEqual([
      ['hero-full-1920', 1920, 1280],
      ['hero-full-2880', 2880, 1920],
      ['hero-full-3840', 3840, 2560],
      ['hero-full-6000', 6000, 4000],
    ])
    // 剛好 4:3 算橫式
    expect(summary({ width: 4000, height: 3000, focalY: 0.5, largestVariantWidth: 2400 }).map(([name]) => name)).toEqual([
      'hero-full-1920',
      'hero-full-2880',
      'hero-full-3840',
      'hero-full-4000',
    ])
    expect(planHeroVariants({ width: 1600, height: 900, focalY: 0.5, largestVariantWidth: 1600 }).variants).toEqual([])
    expect(planHeroVariants({ width: 3000, height: 2000, focalY: 0.5, largestVariantWidth: 2400 }).variants.every((item) => item.crop === null)).toBe(true)
  })

  it('超過 WebP 單邊上限（16383）的規格略過', () => {
    const names = planHeroVariants({ width: 20000, height: 30000, focalY: 0.5, largestVariantWidth: 1600 }).variants.map((item) => item.variant)
    expect(names).toEqual(['hero-0500-1920', 'hero-0500-2880', 'hero-0500-3840', 'hero-full-2400'])
  })
})
