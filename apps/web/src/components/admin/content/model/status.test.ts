import { describe, expect, it } from 'vitest'
import { PUBLIC_STATE_LABELS, draftLabelOf, publicStateOf, type EntryStatus } from './status'

/*
 * 內容狀態的兩個面向：官網是否有公開版本（已發布／未發布／已下架／已封存），
 * 以及草稿是否有尚未發布的修改。「已發布，同時有新草稿」時官網仍顯示原本的公開版本。
 */

function status(patch: Partial<EntryStatus> = {}): EntryStatus {
  return { published: false, everPublished: false, archived: false, hasUnpublishedChanges: true, review: 'none', ...patch }
}

describe('publicStateOf（官網目前的狀態）', () => {
  it('從未發布 → 未發布；目前有公開版本 → 已發布', () => {
    expect(publicStateOf(status())).toBe('draft')
    expect(publicStateOf(status({ published: true, everPublished: true }))).toBe('published')
  })

  it('曾經發布但目前沒有公開版本 → 已下架', () => {
    expect(publicStateOf(status({ everPublished: true }))).toBe('unpublished')
  })

  it('已封存優先於其他狀態', () => {
    expect(publicStateOf(status({ archived: true, everPublished: true }))).toBe('archived')
    expect(publicStateOf(status({ archived: true, published: true, everPublished: true }))).toBe('archived')
  })

  it('每個狀態都有標籤與說明', () => {
    expect(PUBLIC_STATE_LABELS[publicStateOf(status({ everPublished: true }))].label).toBe('已下架')
  })
})

describe('draftLabelOf（草稿面的標籤）', () => {
  it('已發布且草稿有修改 →「有未發布修改」；沒有修改 →「與公開版本相同」', () => {
    expect(draftLabelOf(status({ published: true, everPublished: true, hasUnpublishedChanges: true }))).toEqual({
      label: '有未發布修改',
      tone: 'warning',
    })
    expect(draftLabelOf(status({ published: true, everPublished: true, hasUnpublishedChanges: false }))).toEqual({
      label: '與公開版本相同',
      tone: 'muted',
    })
  })

  it('從未發布、已下架或已封存時不顯示草稿標籤（公開狀態本身已說明）', () => {
    expect(draftLabelOf(status())).toBeNull()
    expect(draftLabelOf(status({ everPublished: true }))).toBeNull()
    expect(draftLabelOf(status({ archived: true, published: true }))).toBeNull()
  })
})
