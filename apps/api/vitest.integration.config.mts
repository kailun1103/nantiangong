import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import swc from 'unplugin-swc'
import { defineConfig } from 'vitest/config'

// Windows 上若以小寫磁碟代號（c:\）啟動，vitest 會以兩種大小寫路徑載入自身而失敗；固定使用實際路徑
const root = realpathSync.native(fileURLToPath(new URL('.', import.meta.url)))

// 整合測試：test/**/*.int-spec.ts，使用真實 PostgreSQL 測試庫。
// 檔案依序執行（共用同一個測試庫）；測試庫名稱可用 TEST_DATABASE_NAME 覆寫，見 test/support/test-environment.ts
export default defineConfig({
  root,
  plugins: [swc.vite({ jsc: { target: 'es2023' } })],
  test: {
    include: ['test/**/*.int-spec.ts'],
    environment: 'node',
    globals: false,
    globalSetup: [join(root, 'test', 'global-setup.ts')],
    setupFiles: [join(root, 'test', 'setup-env.ts')],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    restoreMocks: true,
  },
})
