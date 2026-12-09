import { Injectable, Logger } from '@nestjs/common'
import type { Request } from 'express'
import type { Readable } from 'node:stream'
import { PrismaService } from '../../database/prisma.service'
import { MediaStatus } from '../../generated/prisma/enums'
import type { MediaVariantName } from './media.constants'
import { MediaStorage } from './storage/media-storage'

export interface VariantFile {
  stream: Readable
  size: number
  mime: string
  etag: string
  // 目前公開內容引用的圖片可給共享快取；只有管理員能看的圖片只給瀏覽器私人快取
  publicCacheable: boolean
}

export type VariantAccess =
  | { kind: 'not-found' }
  | { kind: 'not-modified'; etag: string; publicCacheable: boolean }
  | ({ kind: 'file' } & VariantFile)

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// /media/{mediaId}/{variant} 的權限判斷：
// - 匿名：只提供 READY 且被「目前公開版本」引用的衍生圖（ref scope=REVISION 且 revision_id = entry.published_revision_id）
// - 已登入管理員：任何 READY 衍生圖
// 一律先檢查權限，再處理 If-None-Match，避免以快取驗證探測草稿圖片
@Injectable()
export class MediaAccessService {
  private readonly logger = new Logger(MediaAccessService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
  ) {}

  async resolveVariant(
    request: Request,
    mediaId: string,
    variant: MediaVariantName,
    ifNoneMatch: string | undefined,
  ): Promise<VariantAccess> {
    if (!UUID_PATTERN.test(mediaId)) return { kind: 'not-found' }
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId.toLowerCase() },
      select: {
        id: true,
        status: true,
        trashedAt: true,
        variants: { where: { variant }, select: { id: true, storageKey: true, mime: true } },
      },
    })
    const file = asset?.variants[0]
    if (asset === null || asset.status !== MediaStatus.READY || file === undefined) return { kind: 'not-found' }

    const isPublic = asset.trashedAt === null && (await this.isReferencedByPublishedRevision(asset.id))
    if (!isPublic && !(await this.isActiveAdmin(request))) return { kind: 'not-found' }

    // 衍生圖位元不會被覆寫（換圖或重新處理都產生新 key／新資料列），以資料列 id 當強 ETag
    const etag = `"${file.id}"`
    if (ifNoneMatch !== undefined && matchesEtag(ifNoneMatch, etag)) {
      return { kind: 'not-modified', etag, publicCacheable: isPublic }
    }
    const opened = await this.storage.openRead(file.storageKey)
    if (opened === null) {
      this.logger.error(`衍生圖檔案遺失：${mediaId}/${variant}（${file.storageKey}）`)
      return { kind: 'not-found' }
    }
    return { kind: 'file', ...opened, mime: file.mime, etag, publicCacheable: isPublic }
  }

  private async isReferencedByPublishedRevision(mediaId: string): Promise<boolean> {
    const ref = await this.prisma.contentMediaRef.findFirst({
      where: { mediaId, scope: 'REVISION', revision: { is: { publishedFor: { some: {} } } } },
      select: { id: true },
    })
    return ref !== null
  }

  // 與 AuthGuard 相同的條件（未逾時、帳號啟用、auth_version 一致），但只做判斷，不銷毀 session
  private async isActiveAdmin(request: Request): Promise<boolean> {
    const session = request.session
    const userId = session?.userId
    const authVersion = session?.authVersion
    const expiresAt = session?.absoluteExpiresAt
    if (userId === undefined || authVersion === undefined || expiresAt === undefined) return false
    if (Date.now() >= expiresAt) return false
    const user = await this.prisma.adminUser.findUnique({
      where: { id: userId },
      select: { status: true, authVersion: true },
    })
    return user !== null && user.status === 'ACTIVE' && user.authVersion === authVersion
  }
}

function matchesEtag(header: string, etag: string): boolean {
  if (header.trim() === '*') return true
  return header
    .split(',')
    .map((value) => value.trim().replace(/^W\//, ''))
    .includes(etag)
}
