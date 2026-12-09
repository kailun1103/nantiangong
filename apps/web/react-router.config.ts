import type { Config } from '@react-router/dev/config'

export default {
  // 沿用原本的 src 目錄結構，route module 直接放在 src/pages
  appDirectory: 'src',
  ssr: true,
  // 預設輸出到 build；設 WEB_BUILD_DIR（相對 apps/web，須在 apps/web 底下以解析 node_modules）可讓多份 build 並存
  buildDirectory: process.env.WEB_BUILD_DIR ?? 'build',
} satisfies Config
