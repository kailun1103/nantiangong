import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const options = {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, WEB_BUILD_DIR: 'build-cloudflare', WRANGLER_SEND_METRICS: 'false', WRANGLER_LOAD_DOT_ENV: 'false' },
}
execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build', '-w', '@nantiangong/web'], options)
if (!readFileSync('apps/web/build-cloudflare/server/index.js', 'utf8').includes('previewRequest')) {
  throw new Error('Cloudflare SSR 入口未載入')
}
// 首頁主視覺靜態檔（npm run cf:hero-images -- --static 產生）放進網站的 assets，由 Worker 驗證身分後送出
for (const { name } of JSON.parse(readFileSync('cloudflare/hero-static/manifest.json', 'utf8')).files) {
  copyFileSync('cloudflare/hero-static/' + name, 'apps/web/build-cloudflare/client/assets/' + name)
}
// 只打包，絕不從這個指令部署。
execFileSync(
  process.execPath,
  [
    'node_modules/wrangler/bin/wrangler.js',
    'deploy',
    '--dry-run',
    '-c',
    'cloudflare/wrangler.jsonc',
    '--outdir',
    fileURLToPath(new URL('./dist', import.meta.url)),
  ],
  options,
)
