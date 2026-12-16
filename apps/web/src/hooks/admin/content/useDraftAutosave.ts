import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { SaveState } from '../../../components/admin/ui/SaveStatus'
import { DraftSaveQueue, type DraftQueueSnapshot, type DraftSaveRequest, type DraftSaveResult, type FlushOutcome } from './draftSaveQueue'

interface Options<P> {
  /** 載入時的草稿 version 與內容；之後只透過 reset() 更換 */
  version: number
  payload: P
  save: (request: DraftSaveRequest<P>) => Promise<DraftSaveResult>
  isConflict: (error: unknown) => boolean
  /** 停止輸入多久後自動儲存 */
  debounceMs?: number
  /** 連續輸入時最長多久一定儲存一次 */
  maxWaitMs?: number
}

export interface DraftAutosave<P> {
  snapshot: DraftQueueSnapshot
  /** 給 SaveStatus 的狀態 */
  saveState: SaveState
  /** 使用者輸入（排程 autosave） */
  edit: (payload: P) => void
  /** 明確儲存：立即送出並建立版本 checkpoint */
  saveNow: () => Promise<FlushOutcome>
  /** 送出尚未儲存的輸入並等待（發布、下架等操作前使用） */
  flush: () => Promise<FlushOutcome>
  retry: () => void
  /** 以伺服器資料重新開始 */
  reset: (version: number, payload: P) => void
  /** 伺服器 version 前進（工作流程操作後） */
  rebase: (version: number) => void
  overwriteWithLocal: (serverVersion: number) => Promise<FlushOutcome>
  /** 工作流程操作遇到版本衝突時標記 */
  markConflict: (error: unknown) => void
  getPayload: () => P
  /** 目前已知的伺服器草稿 version（非同步流程中取最新值） */
  getVersion: () => number
}

function toSaveState(snapshot: DraftQueueSnapshot): SaveState {
  switch (snapshot.status) {
    case 'saving':
      return 'saving'
    case 'failed':
    case 'conflict':
      return 'failed'
    case 'dirty':
      return 'unsaved'
    case 'idle':
      return 'saved'
  }
}

/**
 * 草稿自動儲存：debounce＋單一寫入佇列（DraftSaveQueue）。
 * 分頁切到背景或關閉前會立即送出尚未儲存的輸入。
 */
export function useDraftAutosave<P>({ version, payload, save, isConflict, debounceMs = 1500, maxWaitMs = 10_000 }: Options<P>): DraftAutosave<P> {
  const [queue] = useState(() => new DraftSaveQueue<P>({ version, payload, save, isConflict }))
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot)
  const timerRef = useRef<number | null>(null)
  const firstPendingAtRef = useRef<number | null>(null)

  useEffect(() => {
    queue.setSave(save)
  }, [queue, save])

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = null
    firstPendingAtRef.current = null
  }, [])

  const runNow = useCallback(() => {
    clearTimer()
    queue.run()
  }, [clearTimer, queue])

  const edit = useCallback(
    (next: P) => {
      queue.edit(next)
      const now = Date.now()
      firstPendingAtRef.current ??= now
      const waited = now - firstPendingAtRef.current
      const delay = Math.max(0, Math.min(debounceMs, maxWaitMs - waited))
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(runNow, delay)
    },
    [queue, debounceMs, maxWaitMs, runNow],
  )

  // 分頁切到背景、關閉前：立即送出
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && queue.getSnapshot().hasUnsavedChanges) runNow()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', runNow)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', runNow)
    }
  }, [queue, runNow])

  useEffect(() => clearTimer, [clearTimer])

  const saveNow = useCallback(() => {
    clearTimer()
    return queue.flush({ checkpoint: true })
  }, [clearTimer, queue])

  const flush = useCallback(() => {
    clearTimer()
    return queue.flush()
  }, [clearTimer, queue])

  const retry = useCallback(() => {
    clearTimer()
    queue.retry()
  }, [clearTimer, queue])

  const reset = useCallback(
    (nextVersion: number, nextPayload: P) => {
      clearTimer()
      queue.reset(nextVersion, nextPayload)
    },
    [clearTimer, queue],
  )

  const rebase = useCallback((nextVersion: number) => queue.rebase(nextVersion), [queue])
  const overwriteWithLocal = useCallback((serverVersion: number) => queue.overwriteWithLocal(serverVersion), [queue])
  const markConflict = useCallback((error: unknown) => queue.markConflict(error), [queue])
  const getPayload = useCallback(() => queue.getPayload(), [queue])
  const getVersion = useCallback(() => queue.getVersion(), [queue])

  return { snapshot, saveState: toSaveState(snapshot), edit, saveNow, flush, retry, reset, rebase, overwriteWithLocal, markConflict, getPayload, getVersion }
}
