import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import sharp from 'sharp'
import * as hero from './hero-images.mjs'

test('與 public-image.ts 的常數與名稱規則一致', async () => {
  // 腳本無法匯入 TS，常數是複製的：把共用程式即時編譯後逐項比對
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../apps/api/src/modules/content/public-image.ts', import.meta.url))],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    logLevel: 'silent',
  })
  const shared = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))
  for (const name of ['HERO_WIDE_ASPECT', 'HERO_WIDE_WIDTHS', 'HERO_FULL_WIDTHS', 'HERO_WEBP_QUALITY']) assert.deepEqual(hero[name], shared[name], name)
  for (const y of [0, 0.0004, 0.0005, 0.38, 0.3804, 0.3805, 0.5, 0.9995, 1, -1, 2, NaN, Infinity])
    assert.equal(hero.heroFocalKey(y), shared.heroFocalKey(y), String(y))
  for (const name of ['hero-0380-1920', 'hero-full-2400', 'hero-1000-12345', 'hero-0380-19', 'hero-0380-123456', 'hero-abc-1920', 'w2400'])
    assert.deepEqual(hero.parseHeroVariant(name), shared.parseHeroVariant(name), name)
  assert.equal(hero.heroVariantName('0380', 1920.4), shared.heroVariantName('0380', 1920.4))
})

test('直式原檔：依四捨五入後的焦點裁成 4:3 橫幅，另做比一般衍生圖大的整張圖', () => {
  const { key, items } = hero.planHero({ width: 5046, height: 7572, focalY: 0.38, largest: 1599 })
  assert.equal(key, '0380')
  // Hb = round(3784.5) = 3785；top = round((7572 − 3785) × 0.38) = 1439
  const crop = { left: 0, top: 1439, width: 5046, height: 3785 }
  assert.deepEqual(items, [
    { variant: 'hero-0380-1920', width: 1920, height: 1440, crop },
    { variant: 'hero-0380-2880', width: 2880, height: 2160, crop },
    { variant: 'hero-0380-3840', width: 3840, height: 2880, crop },
    { variant: 'hero-0380-5046', width: 5046, height: 3785, crop },
    { variant: 'hero-full-2400', width: 2400, height: 3601, crop: null },
  ])
  // 原始 focalY 0.3804 會算出 1441；一律用名稱上的 0.380
  assert.equal(hero.planHero({ width: 5046, height: 7572, focalY: 0.3804, largest: 1599 }).items[0].crop.top, 1439)
  const top = (focalY) => hero.planHero({ width: 5046, height: 7572, focalY, largest: 1599 }).items[0].crop.top
  assert.deepEqual([top(0), top(1), top(-3), top(NaN)], [0, 3787, 0, 1894])
  // 一般衍生圖已有 2400 寬時不做整張圖
  assert.ok(hero.planHero({ width: 5046, height: 7572, focalY: 0.38, largest: 2400 }).items.every((i) => i.crop))
})

test('寬度不放大：小於原圖寬的才做，超過 3840 再加原圖寬', () => {
  const plan = (width, height, largest = 1600) =>
    hero.planHero({ width, height, focalY: 0.5, largest }).items.map((i) => [i.variant, i.width, i.height])
  assert.deepEqual(plan(3000, 4000), [
    ['hero-0500-1920', 1920, 1440],
    ['hero-0500-2880', 2880, 2160],
    ['hero-full-2400', 2400, 3200],
  ])
  assert.deepEqual(plan(3840, 5760), [
    ['hero-0500-1920', 1920, 1440],
    ['hero-0500-2880', 2880, 2160],
    ['hero-full-2400', 2400, 3600],
  ])
  // 原圖寬不到 1920：只有一張原寬的橫幅
  assert.deepEqual(plan(1800, 2400), [['hero-0500-1800', 1800, 1350]])
  // 接近方形也算比 4:3 窄
  assert.deepEqual(plan(2000, 2000), [['hero-0500-1920', 1920, 1440]])
  // 橫式（含剛好 4:3）：不裁，整張圖做 HERO_WIDE_WIDTHS 與原圖寬
  assert.deepEqual(plan(6000, 4000, 2400), [
    ['hero-full-1920', 1920, 1280],
    ['hero-full-2880', 2880, 1920],
    ['hero-full-3840', 3840, 2560],
    ['hero-full-6000', 6000, 4000],
  ])
  assert.deepEqual(plan(4000, 3000, 2400), [
    ['hero-full-1920', 1920, 1440],
    ['hero-full-2880', 2880, 2160],
    ['hero-full-3840', 3840, 2880],
    ['hero-full-4000', 4000, 3000],
  ])
  assert.throws(() => hero.planHero({ width: 0, height: 10, focalY: 0.5, largest: 1 }))
})

test('先依 EXIF 方向轉正再裁切，輸出 WebP 不含中繼資料', async () => {
  // 顯示時 200×300：上 75 列紅、中間 150 列綠、下 75 列藍。像素逆時針轉 90° 存檔，EXIF 方向 6 再轉回來
  const width = 200
  const height = 300
  const raw = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw[(y * width + x) * 3 + (y < 75 ? 0 : y < 225 ? 1 : 2)] = 255
  const jpeg = await sharp(raw, { raw: { width, height, channels: 3 } })
    .rotate(270)
    .withMetadata({ orientation: 6 })
    .jpeg({ quality: 95 })
    .toBuffer()
  const meta = await sharp(jpeg).metadata()
  assert.deepEqual([meta.width, meta.height, meta.orientation], [300, 200, 6])
  const { items } = hero.planHero({ ...meta.autoOrient, focalY: 0.5, largest: 100 })
  assert.deepEqual(items, [{ variant: 'hero-0500-200', width: 200, height: 150, crop: { left: 0, top: 75, width: 200, height: 150 } }])
  const webp = await hero.renderHero(jpeg, items[0])
  const out = await sharp(webp).metadata()
  assert.deepEqual([out.format, out.width, out.height], ['webp', 200, 150])
  assert.equal(out.exif, undefined)
  assert.equal(out.icc, undefined)
  assert.equal(out.orientation, undefined)
  const [r, g, b] = (await sharp(webp).stats()).channels.map((c) => c.mean)
  assert.ok(g > 200 && r < 40 && b < 40, `裁切位置錯誤：${[r, g, b].map(Math.round)}`)
})

test('柔化照片裡的信眾姓名：只改指定範圍，範圍內的筆畫讀不出來；尺寸不符時停止', async () => {
  const width = 400
  const height = 300
  const stripes = `<svg width="${width}" height="${height}"><rect width="100%" height="100%" fill="#c33"/>${Array.from({ length: 40 }, (_, i) => `<rect x="${i * 10}" width="4" height="${height}" fill="#111"/>`).join('')}</svg>`
  const source = await sharp(Buffer.from(stripes)).removeAlpha().png().toBuffer()
  const area = [100, 80, 160, 120]
  const output = await hero.redactNames(source, { width, height, areas: [area] })
  const [before, after] = await Promise.all([source, output].map((image) => sharp(image).raw().toBuffer()))
  assert.equal(after.length, before.length)
  const inside = []
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3
      const [left, top, w, h] = area
      if (x < left || x >= left + w || y < top || y >= top + h) assert.equal(after[at], before[at], `範圍外 ${x},${y} 被改動`)
      else if (x > left + 25 && x < left + w - 25 && y > top + 25 && y < top + h - 25) inside.push(after[at])
    }
  // 原本的條紋相差 187；柔化後幾乎是同一個顏色
  assert.ok(Math.max(...inside) - Math.min(...inside) < 25, '範圍內仍看得出筆畫')
  await assert.rejects(hero.redactNames(source, { width: 401, height, areas: [area] }), /尺寸不符/)
  assert.equal(await hero.redactNames(source, undefined), source)
  for (const { width: w, height: h, areas } of Object.values(hero.HERO_REDACT))
    for (const [left, top, areaWidth, areaHeight] of areas) assert.ok(left >= 0 && top >= 0 && left + areaWidth <= w && top + areaHeight <= h)
})
