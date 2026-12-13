// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { fetchMedia, type MediaDetail, type MediaListItem } from '../../../../hooks/admin/media/api'
import type { MediaImageAttrs } from '../../../../lib/rich-text-editor/allowlist'
import { renderWithProviders } from '../../../../test-support/render'
import ImageDialog from './ImageDialog'

/*
 * 長文「插入媒體庫圖片／編輯圖片」對話框：
 * - 只有一個替代文字欄位：就是選圖元件裡、跟著這張圖片的「替代文字」（和內容表單的封面、神明照片等欄位相同），
 *   使用者看到並輸入的內容就是存下的內容（逐字輸入也完整保留）；
 * - 長文圖片的替代文字必填（空白不算），錯誤訊息顯示在這個欄位並由讀屏軟體讀出；
 * - 選圖時帶入媒體庫的預設替代文字，可改寫。
 * 媒體庫的選圖對話框（列表、搜尋、上傳）以替身取代，直接回傳一張圖片；圖片詳細資料（名稱、預設替代文字）以替身回應。
 */

const MEDIA_ID = '3f2b8c1e-7a4d-4e2b-9c1a-0d5e6f7a8b9c'

const picker = vi.hoisted(() => ({ defaultAlt: '' }))

vi.mock('../../media/MediaPickerDialog', () => ({
  default: ({ open, onConfirm }: { open: boolean; onConfirm: (item: MediaListItem, display: null) => void }) =>
    open ? (
      <button type="button" onClick={() => onConfirm(media(MEDIA_ID, { defaultAlt: picker.defaultAlt }), null)}>
        使用這張圖片
      </button>
    ) : null,
}))
vi.mock('../../../../hooks/admin/media/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/admin/media/api')>()),
  fetchMedia: vi.fn(),
}))

const fetchMediaMock = vi.mocked(fetchMedia)

afterEach(() => {
  cleanup()
  fetchMediaMock.mockReset()
  picker.defaultAlt = ''
})

function media(id: string, overrides: Partial<MediaDetail> = {}): MediaDetail {
  return {
    id,
    title: '正殿全景照',
    originalFilename: 'hall.jpg',
    mime: 'image/jpeg',
    bytes: 2048,
    width: 1600,
    height: 1000,
    status: 'READY',
    processingError: null,
    canRetry: false,
    category: null,
    tags: [],
    defaultAlt: '',
    focalX: 0.5,
    focalY: 0.5,
    version: 1,
    trashedAt: null,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    usageCount: 0,
    thumbnailUrl: null,
    previewUrl: null,
    variants: [],
    sha256: 'abc',
    source: 'UPLOAD',
    createdBy: null,
    updatedBy: null,
    ...overrides,
  }
}

function renderDialog(initial: MediaImageAttrs | null = null, defaultAlt = '') {
  picker.defaultAlt = defaultAlt
  fetchMediaMock.mockImplementation((id) => Promise.resolve(media(id, { defaultAlt })))
  const onSubmit = vi.fn<(attrs: MediaImageAttrs) => void>()
  const onClose = vi.fn()
  const result = renderWithProviders(<ImageDialog open initial={initial} onSubmit={onSubmit} onClose={onClose} />)
  return { ...result, onSubmit, onClose, dialog: () => screen.getByRole('dialog', { name: initial ? '編輯圖片' : '插入媒體庫圖片' }) }
}

/** 對話框裡所有標籤以「替代文字」開頭的輸入欄 */
function altFields(dialog: HTMLElement): HTMLInputElement[] {
  return within(dialog).queryAllByLabelText<HTMLInputElement>(/^替代文字/)
}

async function pickImage(user: ReturnType<typeof renderDialog>['user'], dialog: HTMLElement) {
  await user.click(within(dialog).getByRole('button', { name: '選擇圖片' }))
  await user.click(screen.getByRole('button', { name: '使用這張圖片' }))
  await within(dialog).findByText('正殿全景照')
}

describe('ImageDialog 替代文字', () => {
  it('選圖後只有一個替代文字欄位；逐字輸入「正殿全景」，存下的是完整文字', async () => {
    const { user, onSubmit, dialog } = renderDialog()
    await pickImage(user, dialog())

    expect(altFields(dialog())).toHaveLength(1)
    const [alt] = altFields(dialog())
    await user.type(alt, '正殿全景')
    expect(alt.value).toBe('正殿全景')
    await user.click(within(dialog()).getByRole('button', { name: '插入圖片' }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith({ mediaId: MEDIA_ID, alt: '正殿全景' })
  })

  it('輸入後再修改，存下的是最後看到的內容', async () => {
    const { user, onSubmit, dialog } = renderDialog()
    await pickImage(user, dialog())

    const [alt] = altFields(dialog())
    await user.type(alt, '正殿')
    await user.type(alt, '全景（右側）')
    await user.type(alt, '{Backspace}{Backspace}{Backspace}{Backspace}')
    expect(alt.value).toBe('正殿全景')
    await user.type(within(dialog()).getByLabelText(/^圖片說明/), '法會一景')
    await user.click(within(dialog()).getByRole('button', { name: '插入圖片' }))

    expect(onSubmit).toHaveBeenCalledWith({ mediaId: MEDIA_ID, alt: '正殿全景', caption: '法會一景' })
  })

  it('替代文字必填：空白或只有空格時不能插入，錯誤顯示在欄位並由讀屏軟體讀出', async () => {
    const { user, onSubmit, dialog } = renderDialog()
    await pickImage(user, dialog())
    const [alt] = altFields(dialog())
    expect(alt.getAttribute('aria-required')).toBe('true')
    expect(within(dialog()).getByText('必填', { selector: `label[for="${alt.id}"] span` })).toBeTruthy()

    await user.click(within(dialog()).getByRole('button', { name: '插入圖片' }))
    expect(onSubmit).not.toHaveBeenCalled()
    const error = within(dialog()).getByText('請填寫替代文字')
    expect(alt.getAttribute('aria-invalid')).toBe('true')
    expect(alt.getAttribute('aria-describedby')?.split(' ')).toContain(error.id)

    await user.type(alt, '   ')
    await user.click(within(dialog()).getByRole('button', { name: '插入圖片' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(within(dialog()).getByText('請填寫替代文字')).toBeTruthy()

    await user.clear(alt)
    await user.type(alt, ' 正殿全景 ')
    // 填了字之後錯誤提示消失
    expect(within(dialog()).queryByText('請填寫替代文字')).toBeNull()
    expect(alt.hasAttribute('aria-invalid')).toBe(false)
    await user.click(within(dialog()).getByRole('button', { name: '插入圖片' }))
    expect(onSubmit).toHaveBeenCalledWith({ mediaId: MEDIA_ID, alt: '正殿全景' })
  })

  it('還沒選照片時只提示選照片（替代文字欄位在選圖後才出現），不能插入', async () => {
    const { user, onSubmit, dialog } = renderDialog()
    expect(altFields(dialog())).toHaveLength(0)

    await user.click(within(dialog()).getByRole('button', { name: '插入圖片' }))
    expect(within(dialog()).getByText('請選擇一張照片')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()

    await pickImage(user, dialog())
    expect(within(dialog()).queryByText('請選擇一張照片')).toBeNull()
  })

  it('選圖時帶入媒體庫的預設替代文字，可以改寫；存下的是改寫後的內容', async () => {
    const { user, onSubmit, dialog } = renderDialog(null, '本宮正殿')
    await pickImage(user, dialog())

    const [alt] = altFields(dialog())
    expect(alt.value).toBe('本宮正殿')
    await user.clear(alt)
    await user.type(alt, '正殿全景')
    // 改寫後可以一鍵改回媒體庫的預設值
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '改用媒體庫預設：本宮正殿' })).toBeTruthy())
    await user.click(within(dialog()).getByRole('button', { name: '插入圖片' }))

    expect(onSubmit).toHaveBeenCalledWith({ mediaId: MEDIA_ID, alt: '正殿全景' })
  })

  it('編輯圖片：帶入目前的替代文字與說明，改替代文字後存下修改，說明不變', async () => {
    const { user, onSubmit, dialog } = renderDialog({ mediaId: MEDIA_ID, alt: '正殿', caption: '法會一景' })
    await within(dialog()).findByText('正殿全景照')

    expect(altFields(dialog())).toHaveLength(1)
    const [alt] = altFields(dialog())
    expect(alt.value).toBe('正殿')
    expect(within(dialog()).getByLabelText<HTMLInputElement>(/^圖片說明/).value).toBe('法會一景')
    await user.type(alt, '全景')
    await user.click(within(dialog()).getByRole('button', { name: '更新圖片' }))

    expect(onSubmit).toHaveBeenCalledWith({ mediaId: MEDIA_ID, alt: '正殿全景', caption: '法會一景' })
  })
})
