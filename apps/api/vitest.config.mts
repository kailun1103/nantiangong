import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import swc from 'unplugin-swc'
import { defineConfig } from 'vitest/config'

// Windows 上若以小寫磁碟代號（c:\）啟動，vitest 會以兩種大小寫路徑載入自身而失敗；固定使用實際路徑
const root = realpathSync.native(fileURLToPath(new URL('.', import.meta.url)))

// 單元測試：src/**/*.spec.ts，不連資料庫。SWC 讀 tsconfig 的 decorator 設定，保留 Nest DI 需要的 metadata
export default defineConfig({
  root,
  plugins: [swc.vite({ jsc: { target: 'es2023' } })],
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    globals: false,
    restoreMocks: true,
  },
})
