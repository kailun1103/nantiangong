import { AsyncLocalStorage } from 'node:async_hooks'

// 同一個 Worker 同時處理多個人的請求，供 loader 使用的 API 必須隔離。
export const previewRequest = new AsyncLocalStorage<{
  origin: string
  fetch: (request: Request) => Promise<Response>
}>()
