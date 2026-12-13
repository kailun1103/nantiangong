import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import baseConfig from './playwright.config.ts'
import { getE2EEnvironment } from './support/env.ts'

/*
 * WebKit（Safari 的引擎）版 E2E：iPhone 上所有瀏覽器（Safari、Chrome、LINE 內建瀏覽器）都用 WebKit，
 * 是和 Chromium 最常見的差異來源。
 *
 * 除了 projects 與輸出位置，其餘設定（webServer、timeout、locale、時區、trace、E2E_* 環境變數）
 * 一律沿用 playwright.config.ts，兩份設定不會分岔。
 *
 * 執行前要先安裝 WebKit（下載到使用者的 Playwright 快取，不是 npm install）：npx playwright install webkit
 * 執行：npx playwright test -c tests/e2e/playwright.webkit.config.ts
 *
 * 注意：Windows／Linux 上的 Playwright WebKit 是 WebKit 引擎的移植版，不是 iOS 的 Safari 本身。
 * 引擎行為（版面、事件、表單、CSS）大致相同，但 iOS 特有的東西（網址列伸縮、虛擬鍵盤推擠版面、
 * 安全區域、相簿選圖、VoiceOver）測不到，仍要用真機確認（docs/manual-test-checklist.md）。
 *
 * 既有 spec 用 isMobile 或 project 名稱開頭（mobile-／desktop-）分辨手機與桌面案例，
 * 所以 project 名稱沿用同樣的開頭；iPhone 15 的裝置設定本身就是 isMobile、hasTouch。
 */

const e2e = getE2EEnvironment()

export default defineConfig({
  ...baseConfig,
  // 和 Chromium 版分開放，兩者先後執行時不會清掉對方失敗時留下的 trace 與截圖（都在已忽略的 test-results/ 底下）
  outputDir: path.join(e2e.repoRoot, 'test-results', 'e2e-webkit'),
  reporter: [['list'], ['html', { outputFolder: path.join(e2e.repoRoot, 'test-results', 'playwright-report-webkit'), open: 'never' }]],

  projects: [
    { name: 'desktop-webkit', use: { ...devices['Desktop Safari'] } },
    // iPhone 15：393×659（Safari 扣掉網址列與工具列後的可視範圍）、isMobile、hasTouch、iOS Safari 的 UA
    { name: 'mobile-webkit', use: { ...devices['iPhone 15'] } },
  ],
})
