import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import { reactRefresh } from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

// React Router route module 可以和元件一起匯出的名稱（框架會處理 HMR）
const ROUTE_MODULE_EXPORTS = [
  'meta',
  'links',
  'headers',
  'loader',
  'action',
  'clientLoader',
  'clientAction',
  'shouldRevalidate',
  'handle',
  'ErrorBoundary',
  'HydrateFallback',
  'Layout',
  'middleware',
  'clientMiddleware',
]

// apps/web 中在 Node 執行、不屬於瀏覽器程式的檔案
const WEB_NODE_FILES = ['apps/web/server.ts', 'apps/web/server-support.ts', 'apps/web/*.config.ts']

export default tseslint.config([
  globalIgnores([
    '**/dist',
    '**/.wrangler',
    '**/build',
    // WEB_BUILD_DIR 產生的平行 build 目錄（例如 apps/web/build-qaweb）
    '**/build-*',
    '**/.react-router',
    '**/coverage',
    'storage',
    'storage-test',
    'test-results',
    'playwright-report',
    'apps/api/src/generated',
    'packages/contracts/src/generated',
  ]),
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2023,
    },
    rules: {
      // 中文排版會使用全形空白（U+3000）
      'no-irregular-whitespace': ['error', { skipJSXText: true, skipStrings: true, skipTemplates: true }],
    },
  },
  // 前端（瀏覽器與 SSR 共用）：React hooks 與 Fast Refresh 規則
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    ignores: WEB_NODE_FILES,
    extends: [reactHooks.configs.flat['recommended-latest'], reactRefresh.configs.vite({ allowExportNames: ROUTE_MODULE_EXPORTS })],
    languageOptions: {
      globals: globals.browser,
    },
  },
  // 後端、工具腳本與測試：Node 環境，不套 React 規則
  {
    files: [...WEB_NODE_FILES, 'cloudflare/**/*.mjs', 'apps/api/**/*.ts', 'packages/**/*.ts', 'scripts/**/*.{js,mjs,ts}', 'tests/**/*.ts', '*.{js,mjs,ts}'],
    languageOptions: {
      globals: globals.node,
    },
  },
])
