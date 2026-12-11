import { Injectable } from '@nestjs/common'
import { AppError } from '../../common/errors/app-error'
import { taipeiToday } from '../../common/time/taipei-time'
import { PrismaService } from '../../database/prisma.service'
import type { ContentKind } from '../../generated/prisma/enums'
import { ContentAdminService } from './content-admin.service'
import { SINGLETON_KEYS } from './content-kinds'
import { draftOf } from './content-mapper'
import { ContentPublicService, type SingletonPayloads } from './content-public.service'
import type { ContentPreviewDto } from './dto/admin.dto'
import type { ContentPayload, HomePayloadDto, SiteSettingsPayloadDto, TemplePayloadDto } from './dto/payloads.dto'
import { readPayload } from './validation/payload-validation'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// 已登入的預覽：以草稿或指定版本組成與公開 API 相同形狀的資料；不改任何公開內容
@Injectable()
export class ContentPreviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admin: ContentAdminService,
    private readonly publicContent: ContentPublicService,
  ) {}

  async preview(kind: ContentKind, idParam: string, revisionId: string | undefined): Promise<ContentPreviewDto> {
    const entry = await this.admin.findEntry(this.prisma, kind, idParam)
    let payload: ContentPayload
    let previewRevisionId: string | null = null
    if (revisionId !== undefined && revisionId !== '') {
      if (!UUID_PATTERN.test(revisionId)) throw new AppError('NOT_FOUND', '找不到此版本')
      const revision = await this.prisma.contentRevision.findFirst({
        where: { id: revisionId.toLowerCase(), entryId: entry.id },
        select: { id: true, payload: true },
      })
      const parsed = revision === null ? undefined : readPayload(kind, revision.payload)
      if (revision === null || parsed === undefined) throw new AppError('NOT_FOUND', '找不到此版本')
      payload = parsed
      previewRevisionId = revision.id
    } else {
      payload = draftOf(entry)
    }

    const result: ContentPreviewDto = {
      kind,
      revisionId: previewRevisionId,
      site: null,
      service: null,
      event: null,
      deity: null,
      priest: null,
    }
    const now = new Date()
    const slug = entry.slug ?? ''
    switch (payload.kind) {
      case 'HOME':
      case 'TEMPLE':
      case 'SITE_SETTINGS': {
        const singletons = await this.singletonsWith(payload)
        result.site = await this.publicContent.buildSite(singletons, now)
        break
      }
      case 'SERVICE': {
        const booking = entry.bookingService
        if (booking === null) throw new AppError('NOT_FOUND', '此服務缺少預約設定')
        const mapper = await this.publicContent.mapperFor([payload], now)
        result.service = mapper.serviceDetail(
          { id: entry.id, slug, payload },
          {
            serviceId: booking.id,
            enabled: booking.bookingEnabled,
            specialDateOnly: booking.specialDateOnly,
            allowMultiSlot: booking.allowMultiSlot,
          },
        )
        break
      }
      case 'EVENT': {
        const mapper = await this.publicContent.mapperFor([payload], now)
        result.event = mapper.eventDetail({ id: entry.id, slug, payload }, taipeiToday(now))
        break
      }
      case 'DEITY': {
        const mapper = await this.publicContent.mapperFor([payload], now)
        result.deity = mapper.deity({ id: entry.id, slug, payload })
        break
      }
      case 'PRIEST': {
        const mapper = await this.publicContent.mapperFor([payload], now)
        result.priest = mapper.priest({ id: entry.id, slug, payload })
        break
      }
    }
    return result
  }

  // 以預覽的 payload 替換對應部分；其他部分用已發布版本，尚未發布時改用其草稿
  private async singletonsWith(payload: HomePayloadDto | TemplePayloadDto | SiteSettingsPayloadDto): Promise<SingletonPayloads> {
    const rows = await this.prisma.contentEntry.findMany({
      where: {
        OR: [
          { kind: 'HOME', key: SINGLETON_KEYS.HOME },
          { kind: 'TEMPLE', key: SINGLETON_KEYS.TEMPLE },
          { kind: 'SITE_SETTINGS', key: SINGLETON_KEYS.SITE_SETTINGS },
        ],
      },
      select: { kind: true, draftPayload: true, publishedRevision: { select: { payload: true } } },
    })
    let home: HomePayloadDto | undefined = payload.kind === 'HOME' ? payload : undefined
    let temple: TemplePayloadDto | undefined = payload.kind === 'TEMPLE' ? payload : undefined
    let settings: SiteSettingsPayloadDto | undefined = payload.kind === 'SITE_SETTINGS' ? payload : undefined
    for (const row of rows) {
      const parsed =
        (row.publishedRevision === null ? undefined : readPayload(row.kind, row.publishedRevision.payload)) ??
        readPayload(row.kind, row.draftPayload)
      if (parsed?.kind === 'HOME' && home === undefined) home = parsed
      if (parsed?.kind === 'TEMPLE' && temple === undefined) temple = parsed
      if (parsed?.kind === 'SITE_SETTINGS' && settings === undefined) settings = parsed
    }
    if (home === undefined || temple === undefined || settings === undefined) {
      throw new AppError('NOT_FOUND', '首頁、宮廟或網站資訊尚未初始化，請先執行 npm run db:seed')
    }
    return { home, temple, settings }
  }
}
