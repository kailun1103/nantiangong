import { describe, expect, it } from 'vitest'
import { toMediaQuery } from '../../../hooks/admin/media/api'
import {
  clampFocal,
  cropFrames,
  describeUsageField,
  focalToObjectPosition,
  formatBytes,
  mediaConflictRows,
  mediaFieldsText,
  mediaMergePatch,
  parseTags,
  previewAspects,
} from './mediaFormat'

describe('mediaFormat', () => {
  it('編輯衝突：列出差異、標示自己改過的欄位，套用時只送自己改過的欄位', () => {
    const base = { title: 'A', category: '宮廟', tags: ['正殿'], defaultAlt: '', focalX: 0.5, focalY: 0.5 }
    // 其他人改了標籤與替代文字；自己改了名稱與替代文字
    const latest = { ...base, tags: ['正殿', '夜景'], defaultAlt: '別人寫的' }
    const mine = { ...base, title: 'B', defaultAlt: '我寫的' }
    const rows = mediaConflictRows(base, latest, mine)
    expect(rows.map((row) => [row.label, row.latest, row.mine, row.changedByMe])).toEqual([
      ['名稱', 'A', 'B', true],
      ['標籤', '正殿、夜景', '正殿', false],
      ['預設替代文字', '別人寫的', '我寫的', true],
    ])
    // 不送標籤：保留其他人加的「夜景」
    expect(mediaMergePatch(base, mine)).toEqual({ title: 'B', defaultAlt: '我寫的' })
    expect(mediaMergePatch(base, { ...base, focalX: 0.2 })).toEqual({ focalX: 0.2, focalY: 0.5 })
    expect(mediaFieldsText(mine)).toContain('預設替代文字：我寫的')
    expect(mediaFieldsText(base)).toContain('預設替代文字：（未設定）')
  })

  it('裁切預覽：有此用途的實際比例時只顯示這些，無效比例略過', () => {
    const frames = cropFrames('hero', [
      { label: '手機', ratio: '4 / 3' },
      { label: '桌面', ratio: '5 / 4' },
      { label: '壞的', ratio: 'url(x)' },
      { label: '零', ratio: '0 / 1' },
    ])
    expect(frames.map((frame) => [frame.label, frame.css, frame.primary])).toEqual([
      ['手機', '4 / 3', true],
      ['桌面', '5 / 4', true],
    ])
    expect(cropFrames(undefined, [{ label: 'OG', ratio: '1.91 / 1' }]).map((frame) => frame.css)).toEqual(['1.91 / 1'])
    // 沒傳或全部無效時沿用預設比例，目前用途標為此用途
    const fallback = cropFrames('cover', [{ label: '壞的', ratio: 'calc(1)' }])
    expect(fallback.map((frame) => [frame.key, frame.primary])).toEqual([
      ['cover', true],
      ['hero', false],
      ['square', false],
      ['portrait', false],
    ])
  })

  it('使用位置的欄位路徑轉成表單上的欄位名稱', () => {
    expect(describeUsageField('HOME', 'heroImage')).toBe('主視覺照片')
    expect(describeUsageField('PRIEST', 'image')).toBe('肖像')
    expect(describeUsageField('EVENT', 'seo.ogImage')).toBe('分享圖（OG）')
    expect(describeUsageField('SITE_SETTINGS', 'seo.ogImage')).toBe('預設分享圖（OG）')
    expect(describeUsageField('EVENT', 'description.content.2.attrs')).toBe('活動說明（內文圖片）')
    // 不認得的路徑原樣顯示，不會誤標
    expect(describeUsageField('EVENT', 'image')).toBe('image')
    expect(describeUsageField('HOME', 'intro')).toBe('intro')
  })

  it('焦點限制在 0–1 並轉成 object-position', () => {
    expect(clampFocal(1.5)).toBe(1)
    expect(clampFocal(-1)).toBe(0)
    expect(clampFocal(Number.NaN)).toBe(0.5)
    expect(focalToObjectPosition(0.333, 0.75)).toBe('33% 75%')
  })

  it('裁切預覽把目前用途排在第一個', () => {
    expect(previewAspects('cover').map((preset) => preset.aspect)).toEqual(['cover', 'hero', 'square', 'portrait'])
    expect(previewAspects('square').map((preset) => preset.aspect)).toEqual(['square', 'hero', 'portrait'])
    expect(previewAspects(undefined)).toHaveLength(3)
  })

  it('標籤以頓號、逗號、換行分隔並去重', () => {
    expect(parseTags('正殿、夜景, 正殿，\n 香爐 ,')).toEqual(['正殿', '夜景', '香爐'])
  })

  it('檔案大小格式', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(39_887_209)).toBe('38.0 MB')
  })

  it('網址參數轉 API 查詢時忽略無效值', () => {
    expect(toMediaQuery({ page: 2, status: 'READY', usage: 'NOPE', trashed: 'true', sort: 'title', order: 'asc', q: ' 天公 ' })).toEqual({
      page: 2,
      status: 'READY',
      trashed: 'true',
      sort: 'title',
      order: 'asc',
      q: '天公',
    })
    expect(toMediaQuery({ status: 'DONE', pageSize: 500, trashed: 'yes' })).toEqual({})
  })
})
