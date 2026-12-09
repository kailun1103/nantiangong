import { createContext, useContext } from 'react'
import type { MediaImageAttrs } from '../../../../lib/rich-text-editor/allowlist'

export interface MediaImageEditRequest {
  attrs: MediaImageAttrs
  /** 更新這張圖片的屬性 */
  update: (attrs: MediaImageAttrs) => void
}

/** 圖片節點（node view）要求開啟編輯對話框；對話框渲染在編輯區外，避免與 contenteditable 互相干擾 */
export const MediaImageEditContext = createContext<((request: MediaImageEditRequest) => void) | null>(null)

export function useMediaImageEdit() {
  return useContext(MediaImageEditContext)
}
