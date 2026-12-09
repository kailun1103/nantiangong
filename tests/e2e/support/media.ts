import { randomInt } from 'node:crypto'
import { expect, type APIRequestContext } from '@playwright/test'
import sharp from 'sharp'
import { endpoint, expectOk, readPath } from './api.ts'
import { apiUrl, fetchCsrfToken } from './auth.ts'
import type { E2EDatabase } from './db.ts'
import { getE2EEnvironment } from './env.ts'

/*
 * 媒體測試資料：
 * - 測試圖片在執行時以 sharp 產生（每張顏色與雜點都不同），不使用 assets 下的原始照片；
 *   後端以 SHA-256 去重，圖片內容唯一才不會被判成其他測試上傳過的同一張。
 * - 上傳 API：POST /api/v1/admin/media（multipart，欄位 file），回應 { data: { media, duplicate } }。
 * - 圖片網址：/media/{mediaId}/{variant}，variant 為 w400／w960／w1600／w2400。
 */

export interface TestImage {
  name: string
  mimeType: 'image/jpeg' | 'image/png'
  buffer: Buffer
  /** 檔案實際儲存的寬高（未套用 EXIF 方向） */
  width: number
  height: number
}

export interface TestImageOptions {
  /** 檔名（不含副檔名），建議用 unique.slug() */
  baseName: string
  width?: number
  height?: number
  format?: 'jpeg' | 'png'
  /** EXIF 方向（1–8）；6 表示需順時針轉 90 度才是正確方向 */
  orientation?: number
}

/** 產生內容唯一的測試圖片：隨機底色＋左上角一塊隨機雜點 */
export async function createTestImage(options: TestImageOptions): Promise<TestImage> {
  const width = options.width ?? 1200
  const height = options.height ?? 800
  const format = options.format ?? 'jpeg'
  const noiseSize = 32
  const noise = Buffer.alloc(noiseSize * noiseSize * 3)
  for (let index = 0; index < noise.length; index++) noise[index] = randomInt(0, 256)

  let image = sharp({
    create: { width, height, channels: 3, background: { r: randomInt(0, 256), g: randomInt(0, 256), b: randomInt(0, 256) } },
  }).composite([{ input: noise, raw: { width: noiseSize, height: noiseSize, channels: 3 }, left: 0, top: 0 }])
  if (options.orientation !== undefined) image = image.withMetadata({ orientation: options.orientation })
  const buffer = format === 'png' ? await image.png().toBuffer() : await image.jpeg({ quality: 85 }).toBuffer()
  return {
    name: `${options.baseName}.${format === 'png' ? 'png' : 'jpg'}`,
    mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
    buffer,
    width,
    height,
  }
}

/** 讀取圖片實際寬高（衍生圖驗證轉正、尺寸用） */
export async function imageSize(buffer: Buffer): Promise<{ width: number; height: number; format: string }> {
  const metadata = await sharp(buffer).metadata()
  if (metadata.width === undefined || metadata.height === undefined || metadata.format === undefined) {
    throw new Error('無法讀取圖片尺寸')
  }
  return { width: metadata.width, height: metadata.height, format: metadata.format }
}

/** 以 API 上傳（request 需已登入），回傳 media id；上傳本身的畫面流程請在 spec 內走 UI */
export async function uploadMediaViaApi(request: APIRequestContext, image: TestImage): Promise<string> {
  const response = await request.post(apiUrl(endpoint('POST', ['/api/v1/admin/media'])), {
    headers: { 'X-CSRF-Token': await fetchCsrfToken(request), Origin: getE2EEnvironment().appOrigin },
    multipart: { file: { name: image.name, mimeType: image.mimeType, buffer: image.buffer } },
  })
  const body = await expectOk(response, `上傳 ${image.name}`)
  const id = readPath(body, 'data.media.id')
  if (typeof id !== 'string') throw new Error(`上傳回應沒有 data.media.id：${JSON.stringify(body)}`)
  return id
}

export interface MediaRow {
  id: string
  status: 'PROCESSING' | 'READY' | 'FAILED'
  title: string
  trashed: boolean
  width: number | null
  height: number | null
}

export async function findMediaByFilename(db: E2EDatabase, originalFilename: string): Promise<MediaRow | undefined> {
  const row = await db.maybeOne<{ id: string; status: MediaRow['status']; title: string; trashed: boolean; width: number | null; height: number | null }>(
    `select id, status::text as status, title, trashed_at is not null as trashed, width, height
     from media_assets where original_filename = $1`,
    [originalFilename],
  )
  return row
}

export async function readMedia(db: E2EDatabase, id: string): Promise<MediaRow> {
  return db.one<MediaRow>(
    `select id, status::text as status, title, trashed_at is not null as trashed, width, height
     from media_assets where id = $1`,
    [id],
  )
}

/** 等待處理完成（READY）；失敗或逾時直接讓測試失敗 */
export async function waitForMediaReady(db: E2EDatabase, id: string, timeoutMs = 30_000): Promise<MediaRow> {
  await expect
    .poll(async () => (await readMedia(db, id)).status, { timeout: timeoutMs, message: `媒體 ${id} 未在時限內處理完成` })
    .toBe('READY')
  return readMedia(db, id)
}

/** 圖片網址（不在 /api/v1 前綴下） */
export function mediaUrl(mediaId: string, variant: 'w400' | 'w960' | 'w1600' | 'w2400'): string {
  return `/media/${encodeURIComponent(mediaId)}/${variant}`
}

/** 從 img 的 currentSrc／src 取出 media id 與 variant */
export function parseMediaUrl(url: string): { mediaId: string; variant: string } | undefined {
  const match = /\/media\/([^/?#]+)\/(w\d+)/.exec(url)
  if (!match?.[1] || !match[2]) return undefined
  return { mediaId: decodeURIComponent(match[1]), variant: match[2] }
}
