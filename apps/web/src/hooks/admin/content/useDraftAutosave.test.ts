// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftSaveRequest, DraftSaveResult } from './draftSaveQueue'
import { useDraftAutosave } from './useDraftAutosave'

/*
 * 草稿自動儲存的時機（寫入順序由 DraftSaveQueue 負責，見 draftSaveQueue.test.ts）：
 * - 停止輸入 1.5 秒後儲存；連續輸入時最長 10 秒一定儲存一次；
 * - 分頁切到背景、關閉前立即送出尚未儲存的輸入；
 * - 離開編輯頁（卸載）後不再自動送出（站內離開前由「未儲存變更」提醒把關）。
 */

class ConflictError extends Error {}

function setup() {
  const save = vi.fn<(request: DraftSaveRequest<string>) => Promise<DraftSaveResult>>((request) =>
    Promise.resolve({ version: request.expectedVersion + 1, savedAt: '2026-12-12T00:00:00.000Z' }),
  )
  const hook = renderHook(() =>
    useDraftAutosave<string>({ version: 1, payload: '', save, isConflict: (error) => error instanceof ConflictError }),
  )
  return { save, hook }
}

/** 推進假時鐘並讓儲存的 Promise 完成 */
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useDraftAutosave', () => {
  it('停止輸入 1.5 秒後才儲存，期間的多次輸入合併成一次', async () => {
    const { save, hook } = setup()
    act(() => hook.result.current.edit('南'))
    await advance(1000)
    act(() => hook.result.current.edit('南天'))
    await advance(1000)
    act(() => hook.result.current.edit('南天宮'))
    expect(hook.result.current.saveState).toBe('unsaved')
    await advance(1499)
    expect(save).not.toHaveBeenCalled()

    await advance(1)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toEqual({ payload: '南天宮', expectedVersion: 1, checkpoint: false })
    expect(hook.result.current.saveState).toBe('saved')
    expect(hook.result.current.snapshot).toMatchObject({ version: 2, hasUnsavedChanges: false, lastSavedAt: '2026-12-12T00:00:00.000Z' })
  })

  it('一直在輸入時，最長 10 秒也會儲存一次（不會因為持續輸入而遲遲不存）', async () => {
    const { save, hook } = setup()
    for (let i = 1; i <= 10; i += 1) {
      act(() => hook.result.current.edit(`第 ${i} 次`))
      await advance(1000)
    }
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0].payload).toBe('第 10 次')
  })

  it('分頁切到背景時立即送出尚未儲存的輸入', async () => {
    const { save, hook } = setup()
    act(() => hook.result.current.edit('切到背景前的輸入'))
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0].payload).toBe('切到背景前的輸入')
    visibility.mockRestore()
  })

  it('關閉或離開頁面（pagehide）時立即送出', async () => {
    const { save, hook } = setup()
    act(() => hook.result.current.edit('關閉前的輸入'))
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
      await Promise.resolve()
    })
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('明確儲存立即送出並建立版本 checkpoint，不等 debounce', async () => {
    const { save, hook } = setup()
    act(() => hook.result.current.edit('手動儲存'))
    let outcome: string | undefined
    await act(async () => {
      outcome = await hook.result.current.saveNow()
    })
    expect(outcome).toBe('saved')
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toMatchObject({ payload: '手動儲存', checkpoint: true })
    await advance(5000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('儲存失敗或版本衝突時狀態顯示為失敗', async () => {
    const { save, hook } = setup()
    save.mockRejectedValueOnce(new ConflictError('EDIT_CONFLICT'))
    act(() => hook.result.current.edit('衝突'))
    await advance(1500)
    expect(hook.result.current.snapshot.status).toBe('conflict')
    expect(hook.result.current.saveState).toBe('failed')
  })

  // 站內離開前由 useUnsavedChangesPrompt 提醒「變更會遺失」，確認離開後不可再背景寫入
  it('離開編輯頁（卸載）後計時器清除，不會在離開後才送出', async () => {
    const { save, hook } = setup()
    act(() => hook.result.current.edit('未存'))
    hook.unmount()
    await advance(20_000)
    expect(save).not.toHaveBeenCalled()
  })
})
