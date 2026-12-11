import { useCallback, useEffect, useReducer, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { fetchMedia, retryMedia, type MediaDetail } from './api'
import { mediaKeys } from './keys'
import { canRetryUpload, createUploadItems, isActive, isRetryableUploadError, uploadQueueReducer, type UploadItem } from './uploadQueue'
import { uploadMediaFile } from './uploadRequest'

/** 同時上傳的檔案數；伺服器另有處理併發上限 */
const UPLOAD_CONCURRENCY = 2

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '上傳失敗，請稍後再試'
}

function finishState(media: MediaDetail, duplicate: boolean): 'ready' | 'duplicate' | 'failed' {
  if (duplicate) return 'duplicate'
  return media.status === 'READY' ? 'ready' : 'failed'
}

interface Options {
  /** 一個檔案完成且可使用（新上傳或媒體庫已有的同一張）時呼叫，例如選圖器自動選取 */
  onReady?: (media: MediaDetail) => void
}

/**
 * 多檔上傳佇列：逐檔上傳與處理狀態、錯誤原因、重試及移除。
 * 排程以事件驅動（加入檔案、完成一個再開始下一個），不在 effect 中觸發上傳。
 * 完成後讓媒體列表與篩選重新取得（媒體庫列表、選圖器都會自動更新）。
 */
export function useUploadQueue(options: Options = {}) {
  const [items, dispatch] = useReducer(uploadQueueReducer, [])
  const queryClient = useQueryClient()
  // 以 ref 保存最新的回呼，上傳進行中元件重新渲染也呼叫到最新的版本
  const onReadyRef = useRef(options.onReady)
  useEffect(() => {
    onReadyRef.current = options.onReady
  })
  const pendingRef = useRef<UploadItem[]>([])
  const activeRef = useRef(0)
  const controllersRef = useRef(new Map<string, AbortController>())

  // 離開頁面時中止仍在進行的上傳
  useEffect(() => {
    const controllers = controllersRef.current
    return () => {
      for (const controller of controllers.values()) controller.abort()
      controllers.clear()
    }
  }, [])

  const refreshLists = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: mediaKeys.lists })
    await queryClient.invalidateQueries({ queryKey: mediaKeys.facets })
  }, [queryClient])

  const run = useCallback(
    async (item: UploadItem) => {
      const controller = new AbortController()
      controllersRef.current.set(item.key, controller)
      dispatch({ type: 'start', key: item.key })
      try {
        const outcome = await uploadMediaFile(
          item.file,
          ({ loaded, total }) => {
            if (total > 0 && loaded >= total) dispatch({ type: 'uploaded', key: item.key })
            else if (total > 0) dispatch({ type: 'progress', key: item.key, progress: loaded / total })
          },
          controller.signal,
        )
        dispatch({ type: 'uploaded', key: item.key })
        const media = await fetchMedia(outcome.mediaId, controller.signal)
        queryClient.setQueryData(mediaKeys.detail(media.id), media)
        dispatch({
          type: 'finish',
          key: item.key,
          state: finishState(media, outcome.duplicate),
          message: outcome.duplicate ? outcome.message : media.status === 'READY' ? '' : (media.processingError ?? outcome.message),
          mediaId: media.id,
        })
        await refreshLists()
        if (media.status === 'READY' && media.trashedAt === null) onReadyRef.current?.(media)
      } catch (error) {
        if (controller.signal.aborted) return
        dispatch({
          type: 'finish',
          key: item.key,
          state: 'rejected',
          message: errorMessage(error),
          mediaId: null,
          retryable: isRetryableUploadError(error),
        })
      } finally {
        controllersRef.current.delete(item.key)
      }
    },
    [queryClient, refreshLists],
  )

  // 依上限啟動 worker；每個 worker 依序取出等待中的檔案上傳，直到佇列清空
  const pump = useCallback(() => {
    while (activeRef.current < UPLOAD_CONCURRENCY && pendingRef.current.length > 0) {
      activeRef.current += 1
      void (async () => {
        try {
          for (let next = pendingRef.current.shift(); next; next = pendingRef.current.shift()) await run(next)
        } finally {
          activeRef.current -= 1
        }
      })()
    }
  }, [run])

  const addFiles = useCallback(
    (files: readonly File[]) => {
      if (files.length === 0) return
      const created = createUploadItems(files)
      dispatch({ type: 'add', items: created })
      pendingRef.current.push(...created.filter((item) => item.state === 'queued'))
      pump()
    },
    [pump],
  )

  /** 上傳失敗（網路中斷等）：重新上傳同一個檔案 */
  const retryUpload = useCallback(
    (item: UploadItem) => {
      if (!canRetryUpload(item)) return
      dispatch({ type: 'retry', key: item.key })
      pendingRef.current.push(item)
      pump()
    },
    [pump],
  )

  /** 已建立但處理失敗：請伺服器重新處理 */
  const retryProcessing = useCallback(
    async (item: UploadItem) => {
      if (item.state !== 'failed' || item.mediaId === null) return
      dispatch({ type: 'retryProcessing', key: item.key })
      try {
        const media = await retryMedia(item.mediaId)
        queryClient.setQueryData(mediaKeys.detail(media.id), media)
        dispatch({
          type: 'finish',
          key: item.key,
          state: media.status === 'READY' ? 'ready' : 'failed',
          message: media.status === 'READY' ? '' : (media.processingError ?? '處理失敗'),
          mediaId: media.id,
        })
        await refreshLists()
        if (media.status === 'READY' && media.trashedAt === null) onReadyRef.current?.(media)
      } catch (error) {
        dispatch({ type: 'finish', key: item.key, state: 'failed', message: errorMessage(error), mediaId: item.mediaId })
      }
    },
    [queryClient, refreshLists],
  )

  const remove = useCallback((key: string) => {
    pendingRef.current = pendingRef.current.filter((item) => item.key !== key)
    dispatch({ type: 'remove', key })
  }, [])

  const clearFinished = useCallback(() => dispatch({ type: 'clearFinished' }), [])

  return {
    items,
    busy: items.some((item) => isActive(item) || item.state === 'queued'),
    addFiles,
    retryUpload,
    retryProcessing,
    remove,
    clearFinished,
  }
}
