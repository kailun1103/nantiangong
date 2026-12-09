import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type TestAgent from 'supertest/lib/agent'
import type { PrismaService } from '../../src/database/prisma.service'
import type { ContentKind, ContentRefScope } from '../../src/generated/prisma/enums'
import { readString } from '../helpers'

// 媒體整合測試共用：產生小圖、上傳、建立內容引用

// 產生純色＋漸層的小圖；orientation 會寫入 EXIF（6 = 需順時針轉 90 度）
export async function makeJpeg(width: number, height: number, options: { orientation?: number; seed?: number } = {}): Promise<Buffer> {
  const seed = options.seed ?? 0
  const image = sharp({
    create: { width, height, channels: 3, background: { r: (seed * 37) % 256, g: (seed * 91) % 256, b: 120 } },
  }).jpeg({ quality: 80 })
  if (options.orientation !== undefined) return image.withMetadata({ orientation: options.orientation }).toBuffer()
  return image.toBuffer()
}

export function makePng(width: number, height: number, seed = 1): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: { r: seed % 256, g: 10, b: 200, alpha: 1 } } })
    .png()
    .toBuffer()
}

export function makeWebp(width: number, height: number, seed = 2): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 30, g: seed % 256, b: 60 } } })
    .webp()
    .toBuffer()
}

// 上傳並回傳 media id（失敗時丟出含回應內容的錯誤）
export async function uploadImage(agent: TestAgent, buffer: Buffer, filename: string): Promise<string> {
  const response = await agent.post('/api/v1/admin/media').attach('file', buffer, filename)
  if (response.status !== 201 && response.status !== 200) {
    throw new Error(`上傳失敗（${response.status}）：${JSON.stringify(response.body)}`)
  }
  return readString(response.body, 'data', 'media', 'id')
}

export interface ContentFixture {
  entryId: string
  revisionId: string
}

// 以 Prisma 直接建立內容與一個版本（不經 content API），供引用測試使用
export async function createContentFixture(
  prisma: PrismaService,
  options: { kind?: ContentKind; title?: string; published?: boolean } = {},
): Promise<ContentFixture> {
  const kind = options.kind ?? 'EVENT'
  const entry = await prisma.contentEntry.create({
    data: { kind, slug: `fixture-${randomUUID().slice(0, 8)}`, draftPayload: { title: options.title ?? '測試活動' } },
  })
  const revision = await prisma.contentRevision.create({
    data: { entryId: entry.id, revisionNo: 1, payload: { title: options.title ?? '測試活動' } },
  })
  if (options.published === true) {
    await prisma.contentEntry.update({ where: { id: entry.id }, data: { publishedRevisionId: revision.id } })
  }
  return { entryId: entry.id, revisionId: revision.id }
}

export async function addMediaRef(
  prisma: PrismaService,
  fixture: ContentFixture,
  mediaId: string,
  scope: ContentRefScope,
  fieldPath = 'cover.image',
): Promise<string> {
  const ref = await prisma.contentMediaRef.create({
    data: {
      entryId: fixture.entryId,
      scope,
      revisionId: scope === 'REVISION' ? fixture.revisionId : null,
      fieldPath,
      mediaId,
    },
  })
  return ref.id
}
