import { defineConfig } from 'vitest/config'

// 測試不載入 React Router 的 Vite plugin，只驗證純函式與瀏覽器無關的行為
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // 刻意用非台北時區執行，確保日期邏輯不依賴執行環境的本地時區
    env: { TZ: 'America/Los_Angeles' },
  },
})
