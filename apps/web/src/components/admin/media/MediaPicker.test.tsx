// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import { fetchMedia } from '../../../hooks/admin/media/api'
import { renderWithProviders } from '../../../test-support/render'
import MediaPicker, { type MediaRef } from './MediaPicker'

vi.mock('../../../hooks/admin/media/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/media/api')>()),
  fetchMedia: vi.fn(),
}))

beforeEach(() => {
  // 這裡只看替代文字的字數，媒體詳細維持載入中
  vi.mocked(fetchMedia).mockReturnValue(new Promise(() => undefined))
})

afterEach(() => {
  cleanup()
  vi.mocked(fetchMedia).mockReset()
})

function ref(alt: string): MediaRef {
  return { mediaId: '00000000-0000-4000-8000-0000000000e1', alt, focalX: 0.5, focalY: 0.5, zoom: 1 }
}

describe('MediaPicker 替代文字字數', () => {
  // 字數與內容圖片替代文字的後端上限（MaxLength 200）相同：emoji、❤️ 算 1 字。
  // 例如媒體庫存得下的 200 個 ❤️ 預設替代文字，帶進內容後不應顯示為 400 字
  it.each([
    ['❤️', '❤️'],
    ['emoji', '😀'],
  ])('200 個 %s：字數顯示 200／200', (_name, char) => {
    renderWithProviders(<MediaPicker value={ref(char.repeat(200))} onChange={() => undefined} />)
    expect(screen.getByText('200／200')).toBeTruthy()
  })
})
