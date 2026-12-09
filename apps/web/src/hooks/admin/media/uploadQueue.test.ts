import { describe, expect, it } from 'vitest'
import { ApiError, NetworkError } from '../../../lib/api/errors'
import { canRetryUpload, createUploadItems, isRetryableUploadError, precheckFile, uploadQueueReducer, type UploadItem } from './uploadQueue'

function file(name: string, type: string, size = 10): File {
  return new File([new Uint8Array(size)], name, { type })
}

describe('uploadQueue', () => {
  it('瀏覽器端先擋明顯不支援的檔案', () => {
    expect(precheckFile(file('a.jpg', 'image/jpeg'))).toBeNull()
    expect(precheckFile(file('a.WEBP', ''))).toBeNull()
    expect(precheckFile(file('a.gif', 'image/gif'))).toContain('只接受')
    expect(precheckFile(file('a.png', 'image/png', 0))).toBe('檔案是空的')
  })

  it('狀態轉換：開始、進度、完成、重試、移除與清除', () => {
    let items: UploadItem[] = createUploadItems([file('1.jpg', 'image/jpeg'), file('2.jpg', 'image/jpeg'), file('3.jpg', 'image/jpeg'), file('x.txt', 'text/plain')])
    expect(items.map((item) => item.state)).toEqual(['queued', 'queued', 'queued', 'rejected'])
    const first = items.slice(0, 2)
    for (const item of first) items = uploadQueueReducer(items, { type: 'start', key: item.key })
    expect(items.map((item) => item.state)).toEqual(['uploading', 'uploading', 'queued', 'rejected'])

    const [a, b] = first
    if (!a || !b) throw new Error('應有兩個項目')
    items = uploadQueueReducer(items, { type: 'progress', key: a.key, progress: 2 })
    expect(items[0]?.progress).toBe(1)
    items = uploadQueueReducer(items, { type: 'uploaded', key: a.key })
    items = uploadQueueReducer(items, { type: 'finish', key: a.key, state: 'ready', message: '上傳完成', mediaId: 'm1' })
    expect(items[0]).toMatchObject({ state: 'ready', mediaId: 'm1', message: '上傳完成' })

    // 進行中的項目不可移除；失敗項可移除；完成項可一次清除
    items = uploadQueueReducer(items, { type: 'remove', key: b.key })
    expect(items).toHaveLength(4)
    items = uploadQueueReducer(items, { type: 'finish', key: b.key, state: 'rejected', message: '網路中斷', mediaId: null, retryable: true })
    expect(items[1] && canRetryUpload(items[1])).toBe(true)
    items = uploadQueueReducer(items, { type: 'retry', key: b.key })
    expect(items[1]).toMatchObject({ state: 'queued', retryable: false })
    items = uploadQueueReducer(items, { type: 'clearFinished' })
    expect(items.map((item) => item.file.name)).toEqual(['2.jpg', '3.jpg', 'x.txt'])
    // 格式不符的項目不能重試，只能移除
    const rejected = items[2]
    if (!rejected) throw new Error('應有格式不符項目')
    items = uploadQueueReducer(items, { type: 'retry', key: rejected.key })
    expect(items[2]?.state).toBe('rejected')
    items = uploadQueueReducer(items, { type: 'remove', key: rejected.key })
    expect(items).toHaveLength(2)
  })

  it('伺服器判定檔案不合格（格式、損壞、過大）不提供重試；網路或暫時錯誤可重試', () => {
    const fileProblem = (status: number) => new ApiError({ status, code: 'X', message: 'x' })
    expect(isRetryableUploadError(fileProblem(400))).toBe(false)
    expect(isRetryableUploadError(fileProblem(413))).toBe(false)
    expect(isRetryableUploadError(fileProblem(415))).toBe(false)
    expect(isRetryableUploadError(fileProblem(500))).toBe(true)
    expect(isRetryableUploadError(fileProblem(502))).toBe(true)
    expect(isRetryableUploadError(fileProblem(429))).toBe(true)
    expect(isRetryableUploadError(new NetworkError(new Error('reset')))).toBe(true)

    let items = createUploadItems([file('fake.jpg', 'image/jpeg')])
    const [item] = items
    if (!item) throw new Error('應有一個項目')
    items = uploadQueueReducer(items, { type: 'start', key: item.key })
    items = uploadQueueReducer(items, { type: 'finish', key: item.key, state: 'rejected', message: '無法辨識的檔案', mediaId: null, retryable: false })
    expect(items[0] && canRetryUpload(items[0])).toBe(false)
    items = uploadQueueReducer(items, { type: 'retry', key: item.key })
    expect(items[0]?.state).toBe('rejected')
  })
})
