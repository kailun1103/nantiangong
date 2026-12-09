// 以實際大小寫路徑啟動 vitest。
// Windows 從小寫磁碟代號（c:\…）的工作目錄或 PATH 啟動時，vitest 會以 c:/ 與 C:/ 兩種路徑各載入一次自身，
// 測試檔取得的 describe 與 runner 不是同一份而失敗。這裡先把工作目錄與 vitest 入口都換成實際路徑再載入。
// 用法：node scripts/vitest.mjs run（與 apps/api/scripts/vitest.mjs 相同做法）
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const webDir = realpathSync.native(dirname(dirname(fileURLToPath(import.meta.url))))
process.chdir(webDir)

const require = createRequire(join(webDir, 'package.json'))
const entry = realpathSync.native(join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs'))
process.argv = [process.argv[0], entry, ...process.argv.slice(2)]
await import(pathToFileURL(entry).href)
