import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { getE2EEnvironment } from './support/env.ts'

/*
 * E2E 設定：對「正式 build 後的系統」執行（API：npm run start -w @nantiangong/api；
 * web：npm run start -w @nantiangong/web，即 node server.ts 提供 SSR 與 /api、/media 代理）。
 *
 * 建置：預設要求事先執行 npm run build。E2E 驗的是正式產物；測試期間自動 build
 * 會和其他平行工作的人／agent 互相覆寫 dist 與 build。若要一次完成，設定 E2E_BUILD=1。
 * 產物不存在會直接失敗並提示，產物比原始碼舊時印出警告。
 *
 * 環境準備（安全檢查 → 重建 DB → migrate → seed）在 API webServer 的指令 start-api.ts 裡完成，
 * 不放 globalSetup：Playwright 會先啟動 webServer 再跑 globalSetup，見 start-api.ts 說明。
 *
 * 隔離：DB、port、storage 一律使用 E2E 專用值（support/env.ts），可用 E2E_* 環境變數覆寫。
 * 一般執行：npm run build && npm run test:e2e
 * 只列出測試：npx playwright test -c tests/e2e/playwright.config.ts --list
 */

const e2e = getE2EEnvironment()
const buildFirst = ['1', 'true'].includes(process.env.E2E_BUILD?.trim().toLowerCase() ?? '')

function readCount(name: string): number | undefined {
  const raw = process.env[name]?.trim()
  if (!raw) return undefined
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} 必須是非負整數，目前為「${raw}」`)
  return value
}

export default defineConfig({
  testDir: './specs',
  outputDir: path.join(e2e.repoRoot, 'test-results', 'e2e'),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: readCount('E2E_RETRIES') ?? 0,
  workers: readCount('E2E_WORKERS'),
  reporter: [['list'], ['html', { outputFolder: path.join(e2e.repoRoot, 'playwright-report'), open: 'never' }]],

  use: {
    baseURL: e2e.appOrigin,
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    // 失敗時保留 trace 與截圖（test-results/e2e/）；npx playwright show-trace 開啟
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },

  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    // 約 390px 寬的手機（Android Chrome 觸控與 UA）
    { name: 'mobile-chromium', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } },
  ],

  // 依序啟動：API 先完成環境準備並開始監聽，web 才啟動；不重用既有伺服器，port 被占用會直接報錯
  webServer: [
    {
      name: 'api',
      command: 'node --disable-warning=ExperimentalWarning tests/e2e/support/start-api.ts',
      cwd: e2e.repoRoot,
      // 資料庫可用才回 200；503 時 Playwright 會繼續等待
      url: `${e2e.apiOrigin}/api/v1/health/ready`,
      env: { ...e2e.serverEnv },
      reuseExistingServer: false,
      timeout: buildFirst ? 600_000 : 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      name: 'web',
      command: 'npm run start -w @nantiangong/web',
      cwd: e2e.repoRoot,
      port: e2e.webPort,
      env: { ...e2e.serverEnv },
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
})
