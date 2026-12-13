import { reactRouter } from '@react-router/dev/vite'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import {
  createApiProxy,
  loadRootEnv,
  readInternalApiOrigin,
  readTrustTunnelProxy,
  readWebPort,
  securityHeaders,
} from './server-support.ts'

// 開發時 SSR 程式與 Vite 在同一個 Node 程序執行，先載入根 .env，loader 與 meta 才讀得到 APP_ORIGIN 等設定
loadRootEnv()

/** 開發伺服器與正式 server.ts 使用同一個代理實作，/api 與 /media 的行為（含 502 JSON）一致 */
function apiProxy(): Plugin {
  return {
    name: 'nantiangong:api-proxy',
    apply: 'serve',
    configureServer(server) {
      // 直接註冊（不回傳函式），讓代理排在 Vite 與 React Router 的中介層之前；安全標頭與正式模式一致
      server.middlewares.use(securityHeaders())
      server.middlewares.use(createApiProxy(readInternalApiOrigin(), { trustTunnelProxy: readTrustTunnelProxy() }))
    },
  }
}

// 只有預覽站改用 Web Streams，既有本機、ngrok 與 CI 保留 Node 入口。
const preview = process.env.WEB_BUILD_DIR === 'build-cloudflare'
const previewEntry: Plugin = {
  name: 'nantiangong:preview-entry',
  enforce: 'pre',
  resolveId(id) {
    if (id.replaceAll('\\', '/').endsWith('/defaults/entry.server.node.tsx')) {
      return fileURLToPath(new URL('./src/preview-entry.server.tsx', import.meta.url))
    }
  },
}

export default defineConfig({
  define: { 'import.meta.env.VITE_PRIVATE_PREVIEW': JSON.stringify(preview) },
  plugins: [preview && previewEntry, tailwindcss(), reactRouter(), apiProxy()],
  server: {
    port: readWebPort(),
    strictPort: true,
  },
})
