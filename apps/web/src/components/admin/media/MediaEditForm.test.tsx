// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { updateMedia, type MediaDetail } from '../../../hooks/admin/media/api'
import { renderWithProviders } from '../../../test-support/render'
import MediaEditForm from './MediaEditForm'

vi.mock('../../../hooks/admin/media/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/media/api')>()),
  updateMedia: vi.fn(),
}))

const updateMock = vi.mocked(updateMedia)

afterEach(() => {
  cleanup()
  updateMock.mockReset()
})

// 沒有預覽圖（不顯示焦點編輯器），其餘為一般的媒體資料
const MEDIA: MediaDetail = {
  id: '00000000-0000-4000-8000-0000000000d1',
  title: '正殿',
  originalFilename: 'hall.jpg',
  mime: 'image/jpeg',
  bytes: 1024,
  width: 1200,
  height: 800,
  status: 'READY',
  processingError: null,
  canRetry: false,
  category: null,
  tags: [],
  defaultAlt: '',
  focalX: 0.5,
  focalY: 0.5,
  version: 2,
  trashedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  usageCount: 0,
  thumbnailUrl: null,
  previewUrl: null,
  variants: [],
  sha256: '0'.repeat(64),
  source: 'UPLOAD',
  createdBy: null,
  updatedBy: null,
}

const field = (name: RegExp) => screen.getByLabelText(name)
const counterOf = (input: HTMLElement) => document.getElementById(`${input.id}-count`)
const errorOf = (input: HTMLElement) => document.getElementById(`${input.id}-error`)?.textContent ?? null

/** 名稱 120、分類 30、每個標籤 30、預設替代文字 200（字數與後端 MaxLength 相同，emoji 算 1 字） */
function fill(extra: number) {
  fireEvent.change(field(/^名稱/), { target: { value: ` ${'😀'.repeat(120 + extra)} ` } })
  fireEvent.change(field(/^分類/), { target: { value: '❤️'.repeat(30 + extra) } })
  fireEvent.change(field(/^標籤/), { target: { value: `${'🏮'.repeat(30 + extra)}、夜景` } })
  fireEvent.change(field(/^預設替代文字/), { target: { value: '🙏'.repeat(200 + extra) } })
}

describe('MediaEditForm 字數', () => {
  it('各欄位剛好上限的 emoji：字數顯示正確、不提示並送出', async () => {
    updateMock.mockResolvedValue({ ...MEDIA, version: 3 })
    const { user } = renderWithProviders(<MediaEditForm media={MEDIA} categories={[]} onReload={() => undefined} />)
    fill(0)
    expect(counterOf(field(/^名稱/))?.textContent).toBe('120／120')
    expect(counterOf(field(/^預設替代文字/))?.textContent).toBe('200／200')

    await user.click(screen.getByRole('button', { name: '儲存' }))
    for (const name of [/^名稱/, /^分類/, /^標籤/, /^預設替代文字/]) expect(errorOf(field(name))).toBeNull()
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1))
    expect(updateMock.mock.calls[0]?.[1]).toMatchObject({
      expectedVersion: MEDIA.version,
      title: '😀'.repeat(120),
      category: '❤️'.repeat(30),
      tags: ['🏮'.repeat(30), '夜景'],
      defaultAlt: '🙏'.repeat(200),
    })
  })

  it('各欄位多 1 個字：字數顯示超過，送出時逐欄提示且不呼叫 API', async () => {
    const { user } = renderWithProviders(<MediaEditForm media={MEDIA} categories={[]} onReload={() => undefined} />)
    fill(1)
    expect(counterOf(field(/^名稱/))?.textContent).toBe('121／120，已超過字數上限')
    expect(counterOf(field(/^預設替代文字/))?.textContent).toBe('201／200，已超過字數上限')

    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(errorOf(field(/^名稱/))).toBe('名稱請在 120 字以內')
    expect(errorOf(field(/^分類/))).toBe('分類請在 30 字以內')
    expect(errorOf(field(/^標籤/))).toBe('每個標籤請在 30 字以內')
    expect(errorOf(field(/^預設替代文字/))).toBe('替代文字請在 200 字以內')
    expect(updateMock).not.toHaveBeenCalled()
  })
})
