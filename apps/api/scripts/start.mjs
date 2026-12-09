// 正式入口：npm start 一律以 production 模式執行 build 後的 API。
// 根 .env 的 NODE_ENV=development 是給開發流程用的；dotenv 不覆寫已存在的環境變數，所以要在載入前設定。
process.env.NODE_ENV = 'production'

await import('../dist/main.js')
