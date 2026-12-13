// @vitest-environment happy-dom
import { Link } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ApiError, NetworkError } from '../../../lib/api/errors'
import { fetchMedia, retryMedia, type MediaDetail } from '../../../hooks/admin/media/api'
import { uploadMediaFile, type UploadOutcome, type UploadProgress } from '../../../hooks/admin/media/uploadRequest'
import { deferred, type Deferred } from '../../../test-support/fixtures'
import { renderWithProviders } from '../../../test-support/render'
import MediaUploader from './MediaUploader'

/*
 * 上傳區與上傳佇列（useUploadQueue）：實際的 XHR 上傳與媒體 API 以替身取代，
 * 由測試控制每個檔案何時完成、回報進度或失敗。
 */
vi.mock('../../../hooks/admin/media/uploadRequest', () => ({ uploadMediaFile: vi.fn() }))
vi.mock('../../../hooks/admin/media/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/media/api')>()),
  fetchMedia: vi.fn(),
  retryMedia: vi.fn(),
}))

const uploadMock = vi.mocked(uploadMediaFile)
const fetchMediaMock = vi.mocked(fetchMedia)
const retryMediaMock = vi.mocked(retryMedia)

afterEach(() => {
  cleanup()
  uploadMock.mockReset()
  fetchMediaMock.mockReset()
  retryMediaMock.mockReset()
})

function media(id: string, overrides: Partial<MediaDetail> = {}): MediaDetail {
  return {
    id,
    title: id,
    originalFilename: `${id}.jpg`,
    mime: 'image/jpeg',
    bytes: 2048,
    width: 800,
    height: 600,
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

function jpeg(name: string, bytes = 2048): File {
  return new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' })
}

interface PendingUpload {
  deferred: Deferred<UploadOutcome>
  onProgress: (progress: UploadProgress) => void
}

/** 每個檔案的上傳由測試控制：uploads.get(檔名) */
function controlUploads(): Map<string, PendingUpload> {
  const uploads = new Map<string, PendingUpload>()
  uploadMock.mockImplementation((file, onProgress) => {
    const pending = { deferred: deferred<UploadOutcome>(), onProgress }
    uploads.set(file.name, pending)
    return pending.deferred.promise
  })
  fetchMediaMock.mockImplementation((id) => Promise.resolve(media(id)))
  return uploads
}

function renderUploader() {
  return renderWithProviders(
    <>
      <Link to="/admin/media/other">其他頁面</Link>
      <MediaUploader />
    </>,
    { path: '/admin/media', routes: [{ path: '/admin/media/other', Component: () => <h1>其他頁面內容</h1> }] },
  )
}

// 區塊標題也叫「上傳照片」（section 以 aria-labelledby 指向它），所以限定 input
const fileInput = () => screen.getByLabelText('上傳照片', { selector: 'input' }) as HTMLInputElement
const queue = () => screen.getByRole('list', { name: '上傳清單' })
/** 清單中某個檔案的那一列（檔名段落帶有 title） */
function row(name: string): HTMLElement {
  const title = Array.from(queue().querySelectorAll('p[title]')).find((element) => element.getAttribute('title') === name)
  if (!title) throw new Error(`上傳清單中沒有 ${name}`)
  return title.closest('li') as HTMLElement
}

describe('MediaUploader 上傳區', () => {
  it('可一次選多個檔案，只接受 JPEG、PNG、WebP，並以說明文字關聯到檔案欄位', () => {
    renderUploader()
    const input = fileInput()
    expect(input.type).toBe('file')
    expect(input.multiple).toBe(true)
    expect(input.accept).toBe('.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp')
    const hint = document.getElementById(input.getAttribute('aria-describedby') ?? '')
    expect(hint?.textContent).toContain('接受 JPEG、PNG、WebP')
    expect(screen.queryByRole('list', { name: '上傳清單' })).toBeNull()
  })

  it('拖放不支援的格式或空檔案：立即標示上傳失敗並說明原因，不送出、不提供重試，可移除', async () => {
    controlUploads()
    const { user } = renderUploader()
    const zone = screen.getByText('拖放照片到這裡，或選擇檔案').closest('div')?.parentElement as HTMLElement
    fireEvent.drop(zone, {
      dataTransfer: { files: [new File(['GIF89a'], 'anim.gif', { type: 'image/gif' }), new File([], 'empty.png', { type: 'image/png' })] },
    })
    expect(row('anim.gif').textContent).toContain('只接受 JPEG、PNG、WebP 圖片')
    expect(row('anim.gif').textContent).toContain('上傳失敗')
    expect(row('empty.png').textContent).toContain('檔案是空的')
    expect(within(queue()).queryByRole('button', { name: /^重試/ })).toBeNull()
    expect(uploadMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: '從清單移除 anim.gif' }))
    expect(within(queue()).queryByText('anim.gif')).toBeNull()
    expect(within(queue()).getByText('empty.png')).toBeTruthy()
  })

  it('伺服器判定檔案過大（413）：顯示原因，重送結果相同所以不提供重試', async () => {
    uploadMock.mockRejectedValue(new ApiError({ status: 413, code: 'PAYLOAD_TOO_LARGE', message: '檔案太大或像素超過上限' }))
    const { user } = renderUploader()
    await user.upload(fileInput(), jpeg('huge.jpg', 4096))
    await waitFor(() => expect(row('huge.jpg').textContent).toContain('檔案太大或像素超過上限'))
    expect(row('huge.jpg').textContent).toContain('上傳失敗')
    expect(row('huge.jpg').textContent).toContain('4 KB')
    expect(within(row('huge.jpg')).queryByRole('button', { name: /^重試/ })).toBeNull()
    expect(screen.getByRole('button', { name: '從清單移除 huge.jpg' })).toBeTruthy()
  })
})

describe('MediaUploader 多檔佇列', () => {
  it('同時最多上傳兩個檔案，其餘等待；顯示進度，完成後可使用並連到詳細頁', async () => {
    const uploads = controlUploads()
    const { user } = renderUploader()
    await user.upload(fileInput(), [jpeg('a.jpg'), jpeg('b.jpg'), jpeg('c.jpg')])

    await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(2))
    expect(row('a.jpg').textContent).toContain('上傳中 0%')
    expect(row('b.jpg').textContent).toContain('上傳中')
    expect(row('c.jpg').textContent).toContain('等待上傳')
    // 等待中的檔案可以先移除；上傳中的不行
    expect(screen.getByRole('button', { name: '從清單移除 c.jpg' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '從清單移除 a.jpg' })).toBeNull()

    uploads.get('a.jpg')?.onProgress({ loaded: 40, total: 100 })
    await waitFor(() => expect(row('a.jpg').textContent).toContain('上傳中 40%'))
    const progress = within(row('a.jpg')).getByRole('progressbar', { name: 'a.jpg 上傳進度' })
    expect(progress.getAttribute('value')).toBe('40')
    expect(progress.getAttribute('max')).toBe('100')

    uploads.get('a.jpg')?.deferred.resolve({ mediaId: 'media-a', duplicate: false, message: '' })
    await waitFor(() => expect(row('a.jpg').textContent).toContain('可使用'))
    expect(within(row('a.jpg')).getByRole('link', { name: 'a.jpg' }).getAttribute('href')).toBe('/admin/media/media-a')
    // 一個完成後才開始下一個
    await waitFor(() => expect(uploadMock).toHaveBeenCalledTimes(3))
    expect(row('c.jpg').textContent).toContain('上傳中')
  })

  it('媒體庫已有同一張照片：標示「已在媒體庫」並顯示說明', async () => {
    const uploads = controlUploads()
    const { user } = renderUploader()
    await user.upload(fileInput(), jpeg('same.jpg'))
    await waitFor(() => expect(uploads.has('same.jpg')).toBe(true))
    uploads.get('same.jpg')?.deferred.resolve({ mediaId: 'media-old', duplicate: true, message: '媒體庫已有相同的照片' })
    await waitFor(() => expect(row('same.jpg').textContent).toContain('已在媒體庫'))
    expect(row('same.jpg').textContent).toContain('媒體庫已有相同的照片')
  })

  it('「清除已完成」只移除可使用與已在媒體庫的項目，失敗的保留', async () => {
    const uploads = controlUploads()
    const { user } = renderUploader()
    await user.upload(fileInput(), [jpeg('ok.jpg'), jpeg('bad.jpg')])
    await waitFor(() => expect(uploads.size).toBe(2))
    uploads.get('ok.jpg')?.deferred.resolve({ mediaId: 'media-ok', duplicate: false, message: '' })
    uploads.get('bad.jpg')?.deferred.reject(new ApiError({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: '只接受 JPEG、PNG、WebP 圖片' }))
    await waitFor(() => expect(row('ok.jpg').textContent).toContain('可使用'))
    await waitFor(() => expect(row('bad.jpg').textContent).toContain('上傳失敗'))

    await user.click(screen.getByRole('button', { name: '清除已完成' }))
    expect(within(queue()).queryByText('ok.jpg')).toBeNull()
    expect(within(queue()).getByText('bad.jpg')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '清除已完成' })).toBeNull()
  })
})

describe('MediaUploader 失敗與重試', () => {
  it('網路中斷：可重試上傳同一個檔案，成功後變成可使用', async () => {
    fetchMediaMock.mockImplementation((id) => Promise.resolve(media(id)))
    uploadMock.mockRejectedValueOnce(new NetworkError(new Error('上傳連線中斷')))
    uploadMock.mockResolvedValueOnce({ mediaId: 'media-net', duplicate: false, message: '' })
    const { user } = renderUploader()
    const file = jpeg('net.jpg')
    await user.upload(fileInput(), file)
    await waitFor(() => expect(row('net.jpg').textContent).toContain('無法連線到伺服器'))
    expect(row('net.jpg').textContent).toContain('上傳失敗')

    await user.click(within(row('net.jpg')).getByRole('button', { name: /^重試\s*上傳 net\.jpg$/ }))
    await waitFor(() => expect(row('net.jpg').textContent).toContain('可使用'))
    expect(uploadMock).toHaveBeenCalledTimes(2)
    expect(uploadMock.mock.calls[1][0]).toBe(file)
  })

  it('上傳成功但處理失敗：顯示處理錯誤，可請伺服器重新處理', async () => {
    uploadMock.mockResolvedValue({ mediaId: 'media-f', duplicate: false, message: '已上傳' })
    fetchMediaMock.mockResolvedValue(media('media-f', { status: 'FAILED', processingError: '圖片無法解碼', canRetry: true }))
    const processing = deferred<MediaDetail>()
    retryMediaMock.mockReturnValue(processing.promise)
    const { user } = renderUploader()
    await user.upload(fileInput(), jpeg('broken.jpg'))
    await waitFor(() => expect(row('broken.jpg').textContent).toContain('處理失敗'))
    expect(row('broken.jpg').textContent).toContain('圖片無法解碼')
    // 已建立媒體：連到詳細頁，不提供「重試上傳」
    expect(within(row('broken.jpg')).getByRole('link', { name: 'broken.jpg' }).getAttribute('href')).toBe('/admin/media/media-f')
    expect(within(row('broken.jpg')).queryByRole('button', { name: /上傳 broken\.jpg/ })).toBeNull()

    await user.click(within(row('broken.jpg')).getByRole('button', { name: /^重試\s*處理 broken\.jpg$/ }))
    expect(retryMediaMock).toHaveBeenCalledWith('media-f')
    await waitFor(() => expect(row('broken.jpg').textContent).toContain('處理中'))
    processing.resolve(media('media-f'))
    await waitFor(() => expect(row('broken.jpg').textContent).toContain('可使用'))
  })

  it('重新處理仍失敗：保留失敗狀態與原因，可再試', async () => {
    uploadMock.mockResolvedValue({ mediaId: 'media-g', duplicate: false, message: '' })
    fetchMediaMock.mockResolvedValue(media('media-g', { status: 'FAILED', processingError: '圖片無法解碼' }))
    retryMediaMock.mockRejectedValue(new ApiError({ status: 409, code: 'INVALID_TRANSITION', message: '這張照片目前不能重新處理' }))
    const { user } = renderUploader()
    await user.upload(fileInput(), jpeg('stuck.jpg'))
    await user.click(await within(queue()).findByRole('button', { name: /^重試\s*處理 stuck\.jpg$/ }))
    await waitFor(() => expect(row('stuck.jpg').textContent).toContain('這張照片目前不能重新處理'))
    expect(row('stuck.jpg').textContent).toContain('處理失敗')
    expect(within(row('stuck.jpg')).getByRole('button', { name: /^重試\s*處理/ })).toBeTruthy()
  })
})

describe('MediaUploader 離開頁面提醒', () => {
  it('還有檔案在上傳時，站內換頁先確認', async () => {
    const uploads = controlUploads()
    const { user } = renderUploader()
    await user.upload(fileInput(), jpeg('slow.jpg'))
    await waitFor(() => expect(uploads.has('slow.jpg')).toBe(true))

    await user.click(screen.getByRole('link', { name: '其他頁面' }))
    const dialog = await screen.findByRole('dialog', { name: '尚未儲存，確定要離開嗎？' })
    expect(dialog.textContent).toContain('還有照片正在上傳或等待上傳，離開這個頁面會中斷上傳。')
    await user.click(within(dialog).getByRole('button', { name: '留在這頁' }))
    expect(row('slow.jpg').textContent).toContain('上傳中')

    uploads.get('slow.jpg')?.deferred.resolve({ mediaId: 'media-slow', duplicate: false, message: '' })
    await waitFor(() => expect(row('slow.jpg').textContent).toContain('可使用'))
    // 全部完成後不再攔截
    await user.click(screen.getByRole('link', { name: '其他頁面' }))
    expect(await screen.findByRole('heading', { name: '其他頁面內容' })).toBeTruthy()
  })
})
