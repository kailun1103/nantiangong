import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseAppConfig } from '../../../config/app-config'
import { planHeroVariants } from '../hero/hero-variant-plan'
import { LocalMediaStorage } from '../storage/local-media-storage.service'
import { MediaProcessorService } from './media-processor.service'

const BASE_ENV = {
  APP_ORIGIN: 'http://localhost:5173',
  INTERNAL_API_ORIGIN: 'http://127.0.0.1:3000',
  WEB_PORT: '5173',
  API_PORT: '3000',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  SESSION_SECRET: 'x'.repeat(40),
  SESSION_COOKIE_SECURE: 'false',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  MAIL_FROM: 'test <no-reply@example.test>',
  BACKUP_ROOT: 'backups',
  MEDIA_MAX_UPLOAD_BYTES: '100000000',
  MEDIA_MAX_PIXELS: '100000000',
  MEDIA_PROCESS_CONCURRENCY: '1',
}

// 上半紅、下半藍的圖；orientation 有值時把像素存成「轉正前」的方向（6 = 顯示時順時針轉 90 度）
async function redOverBlue(width: number, height: number, orientation?: 6): Promise<Buffer> {
  const storedWidth = orientation === 6 ? height : width
  const storedHeight = orientation === 6 ? width : height
  const pixels = Buffer.alloc(storedWidth * storedHeight * 3)
  for (let y = 0; y < storedHeight; y += 1) {
    for (let x = 0; x < storedWidth; x += 1) {
      // 轉正後的上半部：未轉正時為左半部（順時針轉 90 度後左邊變上面）
      const red = orientation === 6 ? x < storedWidth / 2 : y < storedHeight / 2
      pixels.set(red ? [230, 20, 20] : [20, 20, 230], (y * storedWidth + x) * 3)
    }
  }
  const image = sharp(pixels, { raw: { width: storedWidth, height: storedHeight, channels: 3 } }).jpeg({ quality: 95 })
  return orientation === undefined ? image.toBuffer() : image.withMetadata({ orientation }).toBuffer()
}

async function pixel(path: string, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const offset = (y * info.width + x) * info.channels
  return [data[offset], data[offset + 1], data[offset + 2]]
}

describe('MediaProcessorService.generateHeroVariants', () => {
  let root: string
  let storage: LocalMediaStorage
  let processor: MediaProcessorService

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'ntg-hero-'))
    const config = parseAppConfig({ ...BASE_ENV, MEDIA_ROOT: root }, root)
    storage = new LocalMediaStorage(config)
    await storage.ensureReady()
    processor = new MediaProcessorService(config, storage)
  })
  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('EXIF 方向先轉正再依焦點裁切：焦點在上取到紅色、在下取到藍色，輸出為 WebP 且尺寸正確', async () => {
    const original = join(root, 'rotated.jpg')
    // 轉正後 300×400（直式）
    writeFileSync(original, await redOverBlue(300, 400, 6))

    const top = planHeroVariants({ width: 300, height: 400, focalY: 0, largestVariantWidth: 300 })
    const bottom = planHeroVariants({ width: 300, height: 400, focalY: 1, largestVariantWidth: 300 })
    const [topBand] = await processor.generateHeroVariants(original, top.variants)
    const [bottomBand] = await processor.generateHeroVariants(original, bottom.variants)

    expect(topBand).toMatchObject({ variant: 'hero-0000-300', width: 300, height: 225 })
    expect(bottomBand).toMatchObject({ variant: 'hero-1000-300', width: 300, height: 225 })
    expect(topBand.bytes).toBeGreaterThan(0)
    expect(storage.isStagingPath(topBand.stagingPath)).toBe(true)
    expect((await sharp(topBand.stagingPath).metadata()).format).toBe('webp')

    const [r1, , b1] = await pixel(topBand.stagingPath, 150, 20)
    expect(r1).toBeGreaterThan(180)
    expect(b1).toBeLessThan(80)
    const [r2, , b2] = await pixel(bottomBand.stagingPath, 150, 200)
    expect(r2).toBeLessThan(80)
    expect(b2).toBeGreaterThan(180)
  })

  it('較大的直式圖：橫幅縮到指定寬（4:3），整張圖縮到 2400 寬並維持比例', async () => {
    const original = join(root, 'portrait.jpg')
    writeFileSync(original, await redOverBlue(2500, 3600))
    const plan = planHeroVariants({ width: 2500, height: 3600, focalY: 0.5, largestVariantWidth: 1667 })
    expect(plan.variants.map((item) => item.variant)).toEqual(['hero-0500-1920', 'hero-full-2400'])

    const generated = await processor.generateHeroVariants(original, plan.variants)
    expect(generated.map((item) => [item.variant, item.width, item.height])).toEqual([
      ['hero-0500-1920', 1920, 1440],
      ['hero-full-2400', 2400, 3456],
    ])
  })
})
