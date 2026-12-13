import type { components } from '@nantiangong/contracts'
import { describe, expect, it } from 'vitest'
import { InvalidResponseError } from '../../../lib/api/errors'
import { parseEntry, parseImpact, parseListItem, parsePublishCheck, parseRevision, parseRevisionDetail } from './parse'

/*
 * 內容 API 回應 → 後台畫面資料：
 * - 公開狀態（已發布／曾發布／封存）、送審狀態與「有未發布修改」；
 * - 最後編輯時間與編輯者；
 * - 回應的內容種類與預期不同時視為契約錯誤（不把別種內容當成這一筆顯示）。
 */

type Schemas = components['schemas']

const deityDraft = {
  kind: 'DEITY',
  name: '清水祖師',
  category: 'MAIN',
  description: null,
  image: null,
  statueCount: 1,
  ancestralTemple: '安溪清水巖',
  sortOrder: 1,
} satisfies Schemas['DeityPayloadDto']

function detail(patch: Partial<Schemas['ContentEntryDetailDto']> = {}): Schemas['ContentEntryDetailDto'] {
  return {
    id: 'entry-1',
    kind: 'DEITY',
    key: null,
    slug: 'qingshui',
    slugEditable: false,
    singleton: false,
    title: '清水祖師',
    draftVersion: 7,
    draft: deityDraft,
    published: null,
    hasUnpublishedChanges: true,
    review: null,
    archivedAt: null,
    firstPublishedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
    lastEditedBy: null,
    lastEditedAt: null,
    booking: null,
    ...patch,
  }
}

function listItem(patch: Partial<Schemas['ContentListItemDto']> = {}): Schemas['ContentListItemDto'] {
  return {
    id: 'entry-2',
    kind: 'EVENT',
    key: null,
    slug: 'spring-ritual',
    title: '春季法會',
    category: null,
    date: '2027-03-01',
    sortOrder: 2,
    publishedSortOrder: null,
    published: false,
    publishedRevisionNo: null,
    hasUnpublishedChanges: true,
    reviewPending: false,
    archivedAt: null,
    firstPublishedAt: null,
    draftVersion: 3,
    updatedAt: '2026-12-05T00:00:00.000Z',
    lastEditedBy: null,
    lastEditedAt: null,
    ...patch,
  }
}

describe('parseEntry（編輯頁資料）', () => {
  it('從未發布的草稿：狀態為未發布、無公開版本', () => {
    const entry = parseEntry('DEITY', detail())
    expect(entry).toMatchObject({
      id: 'entry-1',
      kind: 'deities',
      slug: 'qingshui',
      draftVersion: 7,
      publishedPayload: null,
      publishedRevisionId: null,
      updatedAt: '2026-12-05T00:00:00.000Z',
      updatedByName: null,
    })
    expect(entry.draft).toMatchObject({ kind: 'DEITY', name: '清水祖師', category: 'MAIN' })
    expect(entry.status).toEqual({
      published: false,
      everPublished: false,
      archived: false,
      hasUnpublishedChanges: true,
      review: 'none',
      reviewRequestedAt: null,
      reviewRequestedByName: null,
      reviewRequestedVersion: null,
      publishedAt: null,
      publishedRevisionNo: null,
    })
  })

  it('已發布且已送審：帶出公開版本、送審者與送審時的版本', () => {
    const entry = parseEntry(
      'DEITY',
      detail({
        published: { revisionId: 'rev-3', revisionNo: 3, publishedAt: '2026-12-02T00:00:00.000Z', payload: { ...deityDraft, name: '清水祖師（公開版）' } },
        firstPublishedAt: '2026-11-01T00:00:00.000Z',
        review: { requestedVersion: 7, requestedBy: { id: 'u-1', displayName: '王管理員' }, requestedAt: '2026-12-04T00:00:00.000Z' },
        lastEditedAt: '2026-12-04T08:00:00.000Z',
        lastEditedBy: { id: 'u-1', displayName: '王管理員' },
      }),
    )
    expect(entry.publishedPayload).toMatchObject({ name: '清水祖師（公開版）' })
    expect(entry.publishedRevisionId).toBe('rev-3')
    expect(entry.status).toMatchObject({
      published: true,
      everPublished: true,
      review: 'pending',
      reviewRequestedByName: '王管理員',
      reviewRequestedVersion: 7,
      publishedRevisionNo: 3,
    })
    // 最後編輯時間優先於 updatedAt（發布等操作也會更新 updatedAt）
    expect(entry.updatedAt).toBe('2026-12-04T08:00:00.000Z')
    expect(entry.updatedByName).toBe('王管理員')
  })

  it('已下架與已封存', () => {
    expect(parseEntry('DEITY', detail({ firstPublishedAt: '2026-11-01T00:00:00.000Z' })).status).toMatchObject({ published: false, everPublished: true })
    expect(parseEntry('DEITY', detail({ archivedAt: '2026-12-03T00:00:00.000Z' })).status.archived).toBe(true)
  })

  it('回應的內容種類與預期不同時視為契約錯誤', () => {
    expect(() => parseEntry('EVENT', detail())).toThrow(InvalidResponseError)
  })
})

describe('parseListItem（列表一列）', () => {
  it('轉換狀態、待審與排序資訊', () => {
    const item = parseListItem(
      listItem({
        published: true,
        publishedRevisionNo: 4,
        firstPublishedAt: '2026-11-01T00:00:00.000Z',
        reviewPending: true,
        publishedSortOrder: 1,
        lastEditedBy: { id: 'u-2', displayName: '李主管' },
        lastEditedAt: '2026-12-06T00:00:00.000Z',
      }),
    )
    expect(item).toMatchObject({
      apiKind: 'EVENT',
      kind: 'events',
      sortOrder: 2,
      publishedSortOrder: 1,
      updatedAt: '2026-12-06T00:00:00.000Z',
      updatedByName: '李主管',
    })
    expect(item.status).toEqual({
      published: true,
      everPublished: true,
      archived: false,
      hasUnpublishedChanges: true,
      review: 'pending',
      publishedRevisionNo: 4,
    })
  })

  it('沒有最後編輯資訊時用 updatedAt', () => {
    expect(parseListItem(listItem()).updatedAt).toBe('2026-12-05T00:00:00.000Z')
  })
})

describe('版本、發布檢查與影響', () => {
  it('parseRevision／parseRevisionDetail：建立者可能已不存在', () => {
    const dto = { id: 'rev-1', revisionNo: 1, source: 'PUBLISH', createdBy: null, createdAt: '2026-12-01T00:00:00.000Z', isPublished: true, title: '清水祖師' } as const
    expect(parseRevision(dto)).toEqual({
      id: 'rev-1',
      revisionNo: 1,
      source: 'PUBLISH',
      createdByName: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      isPublished: true,
      title: '清水祖師',
    })
    expect(parseRevision({ ...dto, createdBy: { id: 'u-1', displayName: '王管理員' } }).createdByName).toBe('王管理員')
    expect(parseRevisionDetail('DEITY', { ...dto, payload: deityDraft }).payload).toMatchObject({ name: '清水祖師' })
  })

  it('parsePublishCheck：檢查項目帶上欄位名稱', () => {
    expect(
      parsePublishCheck({ ok: false, unchanged: false, issues: [{ path: 'image', category: 'MEDIA', message: '圖片處理中' }] }, { image: '神像照片' }),
    ).toEqual({ ok: false, unchanged: false, issues: [{ path: 'image', label: '神像照片', message: '圖片處理中' }] })
  })

  it('parseImpact：引用來源轉成後台編輯頁連結（單筆內容固定網址）', () => {
    expect(
      parseImpact({
        futureActiveAppointments: 2,
        publicReferences: [
          { entryId: 'home-id', kind: 'HOME', title: '首頁', fieldPath: 'featuredServiceIds.0', label: '首頁精選服務' },
          { entryId: 'event/1', kind: 'EVENT', title: '春季法會', fieldPath: 'relatedServiceIds.0', label: '相關服務' },
        ],
      }),
    ).toEqual({
      futureActiveAppointments: 2,
      references: [
        { label: '首頁精選服務', title: '首頁', href: '/admin/content/home' },
        { label: '相關服務', title: '春季法會', href: '/admin/content/events/event%2F1' },
      ],
    })
  })
})
