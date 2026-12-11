/*
 * 正式模式入口：npm run build 之後以 `node server.ts` 啟動（Node 直接去除型別執行，只能用可擦除語法）。
 * 提供 build/client 靜態檔、/api 與 /media 同源代理，其餘請求交給 React Router SSR。
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import compression from 'compression'
import express from 'express'
import type { ServerBuild } from 'react-router'
import {
  createApiProxy,
  loadRootEnv,
  readInternalApiOrigin,
  readTrustTunnelProxy,
  readWebPort,
  securityHeaders,
  webRoot,
} from './server-support.ts'

// 正式入口一律以 production 模式執行：根 .env 的 NODE_ENV=development 是給開發流程用的。
// 必須在載入 React／React Router 之前設定，否則伺服器會載入開發版 React 並在錯誤頁暴露細節。
process.env.NODE_ENV = 'production'
loadRootEnv()

// WEB_BUILD_DIR：build 輸出目錄（相對 apps/web，預設 build）；多份 build 並存時使用，須與 build 時的值相同
const buildDir = path.resolve(webRoot, process.env.WEB_BUILD_DIR ?? 'build')
const clientDir = path.join(buildDir, 'client')
const serverBuildPath = path.join(buildDir, 'server/index.js')
if (!existsSync(serverBuildPath)) {
  throw new Error(`找不到 ${serverBuildPath}，請先執行 npm run build -w @nantiangong/web`)
}

function isServerBuild(value: unknown): value is ServerBuild {
  return typeof value === 'object' && value !== null && 'routes' in value && 'assets' in value && 'entry' in value
}

const buildModule: unknown = await import(pathToFileURL(serverBuildPath).href)
if (!isServerBuild(buildModule)) throw new Error(`${serverBuildPath} 不是有效的 React Router server build`)

// 動態載入，確保上方的 NODE_ENV 已生效
const { createRequestHandler } = await import('@react-router/express')

const port = readWebPort()
const app = express()
app.disable('x-powered-by')

// 安全標頭最先套用，靜態檔、代理與 SSR 的回應都會帶到
app.use(securityHeaders())

// 代理放在壓縮之前：API 自行決定回應編碼，串流與大型上傳不經過這裡的緩衝
app.use(createApiProxy(readInternalApiOrigin(), { trustTunnelProxy: readTrustTunnelProxy() }))
app.use(compression())

// Vite 產出的 /assets 檔名含內容雜湊，可長期快取；找不到就直接 404，不落到 SSR
app.use('/assets', express.static(path.join(clientDir, 'assets'), { immutable: true, maxAge: '1y', index: false, fallthrough: false }))
// 其他 public 檔案（favicon 等）檔名不變，只做短期快取
app.use(express.static(clientDir, { maxAge: '1h', index: false }))

app.use(createRequestHandler({ build: buildModule, mode: 'production' }))

const server = app.listen(port, (error?: Error) => {
  if (error) throw error
  console.log(`南天宮網站（正式模式）已啟動：http://localhost:${port}`)
})

function shutdown(signal: string) {
  console.log(`收到 ${signal}，關閉伺服器`)
  server.close((error) => {
    if (error) {
      console.error(error)
      process.exitCode = 1
    }
  })
}
process.once('SIGINT', () => shutdown('SIGINT'))
process.once('SIGTERM', () => shutdown('SIGTERM'))
