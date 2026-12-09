import { describe, expect, it } from 'vitest'
import { DraftSaveQueue, type DraftSaveRequest, type DraftSaveResult } from './draftSaveQueue'

class ConflictError extends Error {}

interface Pending {
  request: DraftSaveRequest<string>
  resolve: (result: DraftSaveResult) => void
  reject: (error: unknown) => void
}

/** 可手動控制每個請求何時完成的假伺服器 */
function createServer() {
  const calls: Pending[] = []
  const save = (request: DraftSaveRequest<string>) =>
    new Promise<DraftSaveResult>((resolve, reject) => {
      calls.push({ request, resolve, reject })
    })
  return { calls, save }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function createQueue(server: ReturnType<typeof createServer>, version = 1) {
  return new DraftSaveQueue<string>({
    version,
    payload: 'v0',
    save: server.save,
    isConflict: (error) => error instanceof ConflictError,
    now: () => new Date('2026-12-08T06:00:00Z'),
  })
}

describe('DraftSaveQueue', () => {
  it('同一時間只有一個請求，進行中的新輸入在完成後以新 version 再送', async () => {
    const server = createServer()
    const queue = createQueue(server)
    queue.edit('a')
    queue.run()
    queue.edit('ab')
    queue.run()
    expect(server.calls).toHaveLength(1)
    expect(server.calls[0].request).toEqual({ payload: 'a', expectedVersion: 1, checkpoint: false })

    server.calls[0].resolve({ version: 2 })
    await tick()
    expect(server.calls).toHaveLength(2)
    expect(server.calls[1].request).toEqual({ payload: 'ab', expectedVersion: 2, checkpoint: false })
    expect(queue.getSnapshot().status).toBe('saving')

    server.calls[1].resolve({ version: 3 })
    await tick()
    expect(queue.getSnapshot()).toMatchObject({ status: 'idle', version: 3, hasUnsavedChanges: false })
    expect(queue.getPayload()).toBe('ab')
  })

  it('較舊的回應不覆蓋較新的輸入，也不讓 version 倒退', async () => {
    const server = createServer()
    const queue = createQueue(server, 5)
    queue.edit('first')
    queue.run()
    queue.edit('second')
    // 伺服器回了一個比目前小的 version（例如重送的舊回應）
    server.calls[0].resolve({ version: 4 })
    await tick()
    expect(queue.getSnapshot().version).toBe(5)
    expect(queue.getPayload()).toBe('second')
    expect(queue.getSnapshot().hasUnsavedChanges).toBe(true)
    expect(queue.getSnapshot().status).toBe('dirty')
  })

  it('衝突後停止自動寫入並保留本機內容，選擇以本機為準才以伺服器 version 重送', async () => {
    const server = createServer()
    const queue = createQueue(server, 3)
    queue.edit('mine')
    const flushed = queue.flush()
    server.calls[0].reject(new ConflictError('EDIT_CONFLICT'))
    expect(await flushed).toBe('conflict')
    expect(queue.getSnapshot()).toMatchObject({ status: 'conflict', hasUnsavedChanges: true })

    queue.edit('mine 2')
    queue.run()
    expect(server.calls).toHaveLength(1)

    const overwritten = queue.overwriteWithLocal(7)
    expect(server.calls[1].request).toEqual({ payload: 'mine 2', expectedVersion: 7, checkpoint: true })
    server.calls[1].resolve({ version: 8 })
    expect(await overwritten).toBe('saved')
    expect(queue.getSnapshot()).toMatchObject({ status: 'idle', version: 8 })
  })

  it('網路失敗保留內容，重試時重送同一份內容', async () => {
    const server = createServer()
    const queue = createQueue(server)
    queue.edit('draft')
    queue.run()
    server.calls[0].reject(new TypeError('Failed to fetch'))
    await tick()
    expect(queue.getSnapshot()).toMatchObject({ status: 'failed', hasUnsavedChanges: true })
    queue.retry()
    expect(server.calls[1].request.payload).toBe('draft')
    server.calls[1].resolve({ version: 2, savedAt: '2026-12-08T07:00:00.000Z' })
    await tick()
    expect(queue.getSnapshot()).toMatchObject({ status: 'idle', lastSavedAt: '2026-12-08T07:00:00.000Z' })
  })

  it('明確儲存會等進行中的 autosave 完成，再送一次 checkpoint', async () => {
    const server = createServer()
    const queue = createQueue(server)
    queue.edit('a')
    queue.run()
    const saved = queue.flush({ checkpoint: true })
    expect(server.calls).toHaveLength(1)
    server.calls[0].resolve({ version: 2 })
    await tick()
    expect(server.calls[1].request).toEqual({ payload: 'a', expectedVersion: 2, checkpoint: true })
    server.calls[1].resolve({ version: 3 })
    expect(await saved).toBe('saved')
  })

  it('沒有變更時 flush 立即完成；有 checkpoint 要求時仍送出', async () => {
    const server = createServer()
    const queue = createQueue(server)
    expect(await queue.flush()).toBe('saved')
    expect(server.calls).toHaveLength(0)
    const checkpoint = queue.flush({ checkpoint: true })
    expect(server.calls[0].request).toEqual({ payload: 'v0', expectedVersion: 1, checkpoint: true })
    server.calls[0].resolve({ version: 2 })
    expect(await checkpoint).toBe('saved')
  })

  it('reset 後進行中請求的結果不再採用', async () => {
    const server = createServer()
    const queue = createQueue(server)
    queue.edit('old')
    const flushed = queue.flush()
    queue.reset(10, 'server')
    expect(await flushed).toBe('reset')
    server.calls[0].resolve({ version: 2 })
    await tick()
    expect(queue.getSnapshot()).toMatchObject({ status: 'idle', version: 10, hasUnsavedChanges: false })
    expect(queue.getPayload()).toBe('server')
  })

  it('rebase 只能讓 version 前進', () => {
    const queue = createQueue(createServer(), 4)
    queue.rebase(3)
    expect(queue.getSnapshot().version).toBe(4)
    queue.rebase(6)
    expect(queue.getSnapshot().version).toBe(6)
  })
})
