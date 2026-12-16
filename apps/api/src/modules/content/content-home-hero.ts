import type { PrismaService } from '../../database/prisma.service'
import { SINGLETON_KEYS } from './content-kinds'
import { readPayload } from './validation/payload-validation'

export interface PublishedHomeHero {
  mediaId: string
  focalY: number
}

type EntryReader = Pick<PrismaService, 'contentEntry'>

// 目前公開首頁的主視覺；首頁未發布、已封存、無法讀取或沒有主視覺時為 null
export async function readPublishedHomeHero(prisma: EntryReader): Promise<PublishedHomeHero | null> {
  const row = await prisma.contentEntry.findFirst({
    where: { kind: 'HOME', key: SINGLETON_KEYS.HOME, archivedAt: null },
    select: { publishedRevision: { select: { payload: true } } },
  })
  if (row === null || row.publishedRevision === null) return null
  const payload = readPayload('HOME', row.publishedRevision.payload)
  // 版本快照不經驗證直接讀出，欄位缺少時視為沒有主視覺
  const image = payload?.kind === 'HOME' ? (payload.heroImage ?? null) : null
  if (image === null || typeof image.mediaId !== 'string') return null
  return { mediaId: image.mediaId.toLowerCase(), focalY: image.focalY }
}
