# 南天宮道士壇・禾光道室 官方網站（前端）

React 19 + TypeScript + Vite + Tailwind CSS 4 + React Router 7。純前端，無後端、無資料庫。

## 啟動

需要 Node.js 20.19 以上（建議 22）。

```bash
npm install
npm run dev        # 本地開發，開啟 http://localhost:5173
npm run build      # 型別檢查 + 正式建置，輸出到 dist/
npm run preview    # 預覽 dist/ 的正式版本
npm run lint       # 程式碼檢查
npm run typecheck  # 只做型別檢查
```

## 要改內容，改這幾個檔案

| 內容 | 檔案 |
| --- | --- |
| 宮名、聯絡資訊、開放時間、停車、道長、網站開關 | `src/data/site.ts` |
| 主祀、陪祀神明、護法將帥 | `src/data/deities.ts` |
| 六項服務（新增一筆就會自動產生詳細頁） | `src/data/services.ts` |
| 法會活動 | `src/data/events.ts` 的 `officialEvents` |
| 預約示範用的日期與時段 | `src/data/appointment.ts` |

未確認的欄位保持空白即可，畫面會自動顯示「詳細資訊請洽本宮」或「費用請洽詢」。

## 換上正式照片

1. 把照片放進 `public/images/`（例如 `public/images/deities/qingshui.jpg`）。
2. 在對應資料加上 `image: '/images/deities/qingshui.jpg'`。
3. 首頁主視覺與宮內照片：在 `src/components/home/Hero.tsx`、`Intro.tsx` 的 `ImageSlot` 加上 `src`。

建議比例：主視覺 4:3 或 5:4、神明 4:3、護法 3:4、道長 4:5、法會封面 16:10。

## 上線前檢查

- `src/data/site.ts`：`showDemoEvents` 改為 `false`（隱藏示範法會）
- `src/data/site.ts`：神明介紹草稿經宮方審閱前，`showDraftDescriptions` 改為 `false`
- 填入 `openingHours`、`parking`（確認後）
- `index.html`：補上 `og:image`、`og:url`
- 伺服器設定 SPA fallback：所有路徑都回傳 `index.html`，否則直接開啟 `/about` 這類網址會 404
  - Netlify：`public/_redirects` 寫入 `/* /index.html 200`
  - Vercel：`vercel.json` 加 rewrites 到 `/index.html`
  - Nginx：`try_files $uri /index.html;`

## 預約功能說明

`/appointment` 只是操作展示：資料只存在 React 元件 state，不送出、不寫入 localStorage / sessionStorage / cookie。
之後接後端時，在 `src/pages/AppointmentPage.tsx` 的 `finish()` 呼叫 API 即可，表單欄位定義在 `src/components/appointment/form.ts`。
