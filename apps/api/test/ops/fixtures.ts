import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PrismaService } from '../../src/database/prisma.service'

// ops 整合測試的資料：預約、內容（含公開版本）、媒體資料列與實體檔案、引用、未使用的邀請連結

export interface MediaFixture {
  id: string
  originalKey: string
  variantKey: string
  originalSha256: string
  variantSha256: string
}

export interface OpsFixture {
  serviceEntryId: string
  publishedRevisionId: string
  bookingServiceId: string
  slotId: string
  appointmentId: string
  appointmentReference: string
  media: MediaFixture
  unusedTokenId: string
  usedTokenId: string
}

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

// 在 MEDIA_ROOT 建立一筆媒體的原檔與 w400 衍生圖（隨機內容，SHA-256 寫入資料庫）
export async function createMediaFixture(
  prisma: PrismaService,
  mediaRoot: string,
  options: { trashed?: boolean; writeFiles?: boolean } = {},
): Promise<MediaFixture> {
  const id = randomUUID()
  const shard = id.slice(0, 2)
  const originalKey = `originals/${shard}/${id}.jpg`
  const variantKey = `variants/${shard}/${id}/w400-${randomBytes(4).toString('hex')}.webp`
  const original = randomBytes(4096)
  const variant = randomBytes(1024)
  if (options.writeFiles ?? true) {
    await writeMediaFile(mediaRoot, originalKey, original)
    await writeMediaFile(mediaRoot, variantKey, variant)
  }
  await prisma.mediaAsset.create({
    data: {
      id,
      originalFilename: `photo-${id.slice(0, 8)}.jpg`,
      storageKey: originalKey,
      mime: 'image/jpeg',
      bytes: original.length,
      width: 1200,
      height: 800,
      sha256: sha256(original),
      title: '測試照片',
      status: 'READY',
      trashedAt: options.trashed ? new Date() : null,
      variants: {
        create: { variant: 'w400', storageKey: variantKey, width: 400, height: 267, mime: 'image/webp', bytes: variant.length },
      },
    },
  })
  return { id, originalKey, variantKey, originalSha256: sha256(original), variantSha256: sha256(variant) }
}

export async function writeMediaFile(mediaRoot: string, key: string, data: Buffer): Promise<void> {
  const path = join(mediaRoot, ...key.split('/'))
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data)
}

export async function clearMediaRoot(mediaRoot: string): Promise<void> {
  await rm(mediaRoot, { recursive: true, force: true, maxRetries: 3 })
  await mkdir(join(mediaRoot, 'originals'), { recursive: true })
  await mkdir(join(mediaRoot, 'variants'), { recursive: true })
}

export async function listDirs(root: string, prefix: string): Promise<string[]> {
  try {
    return (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
      .map((entry) => entry.name)
  } catch (error) {
    if (error instanceof Error && Reflect.get(error, 'code') === 'ENOENT') return []
    throw error
  }
}

// 完整情境：已發布的服務內容（公開版本引用媒體）、可預約服務、時段、一筆預約與時間軸、邀請連結
export async function createOpsFixture(
  prisma: PrismaService,
  mediaRoot: string,
  users: { supervisorId: string; adminId: string },
): Promise<OpsFixture> {
  const media = await createMediaFixture(prisma, mediaRoot)
  const payload = {
    name: '安太歲',
    summary: '為新的一年祈求平安',
    image: { mediaId: media.id, alt: '安太歲法會', focalX: 0.5, focalY: 0.5 },
  }
  const entry = await prisma.contentEntry.create({
    data: { kind: 'SERVICE', slug: 'an-tai-sui', draftPayload: payload, draftVersion: 2 },
  })
  const revision = await prisma.contentRevision.create({
    data: { entryId: entry.id, revisionNo: 1, payload, source: 'PUBLISH', createdById: users.supervisorId },
  })
  await prisma.contentEntry.update({
    where: { id: entry.id },
    data: { publishedRevisionId: revision.id, firstPublishedAt: new Date() },
  })
  await prisma.contentMediaRef.createMany({
    data: [
      { entryId: entry.id, scope: 'DRAFT', fieldPath: 'image', mediaId: media.id },
      { entryId: entry.id, scope: 'REVISION', revisionId: revision.id, fieldPath: 'image', mediaId: media.id },
    ],
  })

  const service = await prisma.bookingService.create({
    data: { code: 'an-tai-sui', contentEntryId: entry.id, bookingEnabled: true },
  })
  const startsAt = new Date('2027-01-10T02:00:00Z')
  const endsAt = new Date('2027-01-10T03:00:00Z')
  const slot = await prisma.appointmentSlot.create({
    data: {
      startsAt,
      endsAt,
      capacity: 3,
      createdById: users.adminId,
      slotServices: { create: { serviceId: service.id } },
    },
  })
  const reference = `NTG-${randomBytes(3).toString('hex').toUpperCase()}`
  const appointment = await prisma.appointment.create({
    data: {
      reference,
      serviceId: service.id,
      slotId: slot.id,
      endSlotId: slot.id,
      participantName: '王小明',
      phoneNormalized: '0912345678',
      status: 'PENDING',
      serviceCodeSnapshot: service.code,
      serviceNameSnapshot: '安太歲',
      slotStartsAtSnapshot: startsAt,
      slotEndsAtSnapshot: endsAt,
      idempotencyKey: randomUUID(),
      requestHash: randomBytes(32).toString('hex'),
      createReceipt: { reference, status: 'PENDING' },
      slotHolds: { create: { slotId: slot.id } },
      logs: { create: { action: 'CREATED', toStatus: 'PENDING' } },
    },
  })

  const unused = await prisma.authToken.create({
    data: {
      userId: users.adminId,
      purpose: 'PASSWORD_RESET',
      tokenHash: randomBytes(32).toString('hex'),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    },
  })
  const used = await prisma.authToken.create({
    data: {
      userId: users.adminId,
      purpose: 'INVITE',
      tokenHash: randomBytes(32).toString('hex'),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      usedAt: new Date(),
      createdById: users.supervisorId,
    },
  })

  return {
    serviceEntryId: entry.id,
    publishedRevisionId: revision.id,
    bookingServiceId: service.id,
    slotId: slot.id,
    appointmentId: appointment.id,
    appointmentReference: reference,
    media,
    unusedTokenId: unused.id,
    usedTokenId: used.id,
  }
}
