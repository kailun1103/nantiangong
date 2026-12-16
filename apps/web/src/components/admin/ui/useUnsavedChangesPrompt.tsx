import { useEffect } from 'react'
import { useBlocker } from 'react-router'
import { LOGIN_PATH } from '../../../lib/auth'
import ConfirmDialog from './ConfirmDialog'

const DEFAULT_MESSAGE = '這個頁面有尚未儲存的變更，離開後變更會遺失。'

/** 目前有未儲存變更的提醒（每個使用中的 useUnsavedChangesPrompt／useUnsavedChangesFlag 各自登記），登出前檢查用 */
const dirtyOwners = new Set<symbol>()

/**
 * 是否有頁面有未儲存的變更。登出會先呼叫 API 結束登入、再前往登入頁，
 * 前往登入頁不經過下方的換頁攔截，所以登出按鈕要在呼叫 API 前自行檢查並提醒。
 */
export function hasUnsavedChanges(): boolean {
  return dirtyOwners.size > 0
}

/**
 * 登記「這頁有未儲存的變更」，但不攔站內換頁：
 * - 登出按鈕以 hasUnsavedChanges() 看得到；
 * - 關閉分頁、重新整理或輸入外部網址由瀏覽器的 beforeunload 提示（文字由瀏覽器決定）。
 * 自己用 useBlocker 處理站內換頁的畫面（React Router 一次只能有一個 blocker）用這個；
 * 其他頁面直接用 useUnsavedChangesPrompt。
 */
export function useUnsavedChangesFlag(when: boolean) {
  useEffect(() => {
    if (!when) return
    const owner = Symbol('unsaved-changes')
    dirtyOwners.add(owner)
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      // 舊版瀏覽器需要設定 returnValue 才會顯示提示
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      dirtyOwners.delete(owner)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [when])
}

/**
 * 有未儲存變更時提醒：
 * - 站內換頁（連結、上一頁）以 useBlocker 攔下並顯示確認對話框；同一頁只改查詢字串不攔；
 * - 前往登入頁不攔：登入過期時伺服器端的登入已經結束，變更無法再儲存；攔下的話頁面會停在
 *   「正在登出…」，提醒對話框也已隨頁面卸載而不會出現。登出則由登出按鈕先以 hasUnsavedChanges() 提醒；
 * - 關閉分頁、重新整理或輸入外部網址由瀏覽器的 beforeunload 提示（文字由瀏覽器決定）。
 * 用法：const { dialog } = useUnsavedChangesPrompt(isDirty)；在畫面中渲染 {dialog}。
 */
export function useUnsavedChangesPrompt(when: boolean, message: string = DEFAULT_MESSAGE) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => when && currentLocation.pathname !== nextLocation.pathname && nextLocation.pathname !== LOGIN_PATH,
  )

  useUnsavedChangesFlag(when)

  const dialog = (
    <ConfirmDialog
      open={blocker.state === 'blocked'}
      title="尚未儲存，確定要離開嗎？"
      description={message}
      confirmLabel="離開，不儲存"
      cancelLabel="留在這頁"
      tone="danger"
      onConfirm={() => blocker.proceed?.()}
      onCancel={() => blocker.reset?.()}
    />
  )

  return { dialog, blocker }
}
