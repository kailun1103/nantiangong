import { useCallback, useRef, useState } from 'react'
import type { NotifyOptions } from './types'

/** 同時最多顯示的提示數；新的擠掉舊的 */
const MAX_TOASTS = 2

export interface WorkspaceToast {
  id: number
  message: string
  undo?: NotifyOptions['undo']
}

export function useWorkspaceToasts() {
  const [toasts, setToasts] = useState<WorkspaceToast[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((t) => t.id !== id)), [])

  const notify = useCallback((message: string, options?: NotifyOptions) => {
    const id = nextId.current++
    setToasts((current) => [...current, { id, message, undo: options?.undo }].slice(-MAX_TOASTS))
  }, [])

  return { toasts, notify, dismiss }
}
