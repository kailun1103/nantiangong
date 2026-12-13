import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Windows 上若以小寫磁碟代號（c:\）啟動，vitest 會以兩種大小寫路徑載入自身而失敗；固定使用實際路徑
const root = realpathSync.native(fileURLToPath(new URL('.', import.meta.url)))

// 覆蓋率：單元測試＋整合測試在同一次執行，合併成一份報告。
// 很多後端程式只有整合測試會跑到，分開計算會把它們誤判成沒測到。
// - 兩組測試直接沿用 vitest.config.mts 與 vitest.integration.config.mts 的設定（整合測試仍依序執行、使用測試庫）
// - groupOrder：先跑完單元測試再跑整合測試，避免兩組同時搶資源
// - 需要測試用 PostgreSQL；從根目錄執行 npm run test:coverage 會先啟動
// 報告在 apps/api/coverage/（index.html、coverage-summary.json）
export default defineConfig({
  root,
  test: {
    projects: [
      {
        extends: join(root, 'vitest.config.mts'),
        test: { name: 'unit', sequence: { groupOrder: 0 } },
      },
      {
        extends: join(root, 'vitest.integration.config.mts'),
        test: { name: 'integration', sequence: { groupOrder: 1 } },
      },
    ],
    coverage: {
      enabled: true,
      provider: 'v8',
      include: ['src/**/*.ts'],
      // src/generated/：Prisma 產生的程式碼
      exclude: ['src/generated/**', '**/*.spec.ts'],
      reporter: ['text-summary', 'html', 'json-summary', 'json'],
      reportsDirectory: join(root, 'coverage'),
      // 最低門檻：低於就讓指令失敗（CI 的 integration job 也會失敗）。
      // 設定時（2026-12-12）的實際值：statements 88.8%、branches 83.5%、functions 93.0%、lines 91.2%，
      // 門檻比實際值低約 1.5 個百分點，留空間給小幅變動；新程式沒有測試、拉低整體比例時才會擋下。
      // 覆蓋率穩定上升後可以跟著調高，不要調低來讓 CI 通過
      thresholds: { statements: 87, branches: 82, functions: 91, lines: 89.5 },
    },
  },
})
