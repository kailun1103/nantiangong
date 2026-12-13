import { defineConfig } from 'vitest/config'

// 測試不載入 React Router 的 Vite plugin。
// - *.test.ts：純函式與瀏覽器無關的行為，在 node 環境執行
// - *.test.tsx：元件測試，檔案開頭以 `// @vitest-environment happy-dom` 切換成模擬瀏覽器環境
export default defineConfig({
  test: {
    environment: 'node',
    // server-support.test.ts：正式／開發伺服器共用設定（位於 src 之外）
    include: ['src/**/*.test.{ts,tsx}', 'server-support.test.ts'],
    // 刻意用非台北時區執行，確保日期邏輯不依賴執行環境的本地時區
    env: { TZ: 'America/Los_Angeles' },
    // 覆蓋率：npm run test:coverage -w @nantiangong/web，報告在 apps/web/coverage/（index.html）
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}', 'server-support.ts'],
      // src/test-support/：元件測試共用的 render 輔助，不是產品程式碼
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.d.ts', 'src/test-support/**'],
      reporter: ['text-summary', 'html', 'json-summary', 'json'],
      reportsDirectory: 'coverage',
      // 最低門檻：低於就讓指令失敗（CI 的 checks job 也會失敗）。
      // 設定時（2026-12-12）的實際值：statements 54.9%、branches 53.9%、functions 47.0%、lines 54.7%。
      // 畫面主要靠 E2E 驗證，所以整體數字偏低；門檻比實際值低約 1.5 個百分點，防止新程式完全沒有測試。
      // 覆蓋率穩定上升後可以跟著調高，不要調低來讓 CI 通過
      thresholds: { statements: 53, branches: 52, functions: 45.5, lines: 53 },
    },
  },
})
