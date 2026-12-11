# 南天宮網站完整實作報告

版本：1.0  
確認日期：2026-12-08，Asia/Taipei  
實作對象：Claude  
第一階段目標：在本機完成官網、預約、內容管理後台、帳號、媒體、備份還原及測試。

本文件、[後台功能規格](admin-spec.md)與[Claude 執行指示](claude-handoff.md)合起來構成本次完整實作範圍。此時交付的是實作規格，並不代表其中的程式已完成。三份文件分別負責架構與資料、產品行為、執行與交付，不是三個擇一方案。

## 1. 範圍與最終決策

### 1.1 本次必須完成

| 範圍 | 交付結果 |
| --- | --- |
| 官網 | 沿用現有視覺與網址，改為 React Router SSR，從已發布內容產生頁面與 SEO |
| 預約 | 真實 API、持久化、共同名額、人工確認、防止超收與重複提交 |
| 管理後台 | 總覽、預約、時段、首頁、活動、服務、宮廟、神明、道長、媒體、網站設定、帳號與紀錄 |
| 內容管理 | 表單、Tiptap、媒體選圖、草稿、送審、預覽、主管發布、下架及版本還原 |
| 管理員 | 帳密登入、Session、主管／一般管理員、邀請、停用、修改及重設密碼 |
| 媒體 | 匯入現有素材、上傳、Sharp 衍生圖、分類、焦點、引用檢查、回收桶 |
| 本機運作 | npm workspaces、PostgreSQL 與 Mailpit Compose、環境範例、初始化與正式模式啟動 |
| 品質 | Vitest、Supertest、Playwright、型別與建置檢查、實際 PostgreSQL 併發測試 |
| 維護 | 本機資料庫與媒體備份還原、操作說明、實作驗收紀錄 |

「本機完成」包括正式 build 後仍能執行與更新內容，不以只跑 Vite 開發伺服器作為完成。

### 1.2 暫定與延後項目

- Cloudflare 是未來上雲的優先評估方向；本次不建立雲端資源、不部署、不購買服務。
- 正式網域、SMTP 供應商、雲端媒體儲存、正式備份排程與 CI/CD 延後。
- 影片的用途、轉檔、播放器與串流延後，保留現有 MOV 與 ZIP。
- 宮方尚未提供的歷史、費用、開放時間等保持未填或待確認，不編造。
- 正式個資告知與保存期限由宮方確認；本機使用測試資料，提供設定與告知頁位置，未確認期限前不執行自動刪除。
- 會員、線上付款／捐款、自動 LINE／簡訊、活動線上報名名冊及任意拖拉建站不在本次範圍；活動的報名說明與服務預約功能在範圍內。

以上項目不得被誤列為本機功能的實作缺漏，也不得把範圍內功能改列為未來工作。

### 1.3 已取代的早期方案

最終採 SSR 與資料庫內容管理。早先討論的「官網全預先渲染」「網站內容持續只改 src/data」「僅預約後台」已被取代。React、Vite、Tailwind、既有視覺、pages/components 分法仍保留。

## 2. 既有專案與已完成的前置工作

### 2.1 基線

- 目前為 React 19、TypeScript、Vite 8、Tailwind 4、React Router 7 的 SPA。
- 已有首頁、關於、服務列表／詳細、活動列表／詳細、預約、聯絡及 404。
- 預約四步驟與基本欄位驗證已存在；finish() 只是清空 state，沒有真實提交。
- 活動與時段是示範資料；正式活動陣列為空。神明介紹含尚待宮方審閱的草稿。
- Header 初始化直接讀 window；usePageMeta 透過 useEffect 更新 head；日期使用瀏覽器本地時區，均需配合 SSR 調整。
- vite.config.ts 的 base 是 /nantiangong/；現有建置會複製 404.html，屬舊 GitHub Pages SPA 流程。
- 基線 ESLint 與 npm run build（含 TypeScript 檢查）已通過；當時沒有後端或自動化測試。

### 2.2 素材

已從目前五個 ZIP 解出 61 張 JPG，總計 2,873,711,690 bytes，保留原檔名：

- 原始素材：`assets/source/photos/`。
- 來源清單：`assets/photo-index.csv`，包含來源 ZIP、原路徑、大小與 SHA-256，已逐檔核對。
- `.gitignore` 已忽略 `/assets/source/`。
- ZIP 內的六段影片與專案根目錄的 MOV 尚未處理，原 ZIP 均保留。

這些是前置成果；照片尚未接到官網，也尚未建立媒體庫。素材原檔被 Git 忽略，跨機器交付時需另外提供，CSV 不能取代原檔。

## 3. 技術棧與版本原則

| 部分 | 採用方式 |
| --- | --- |
| 執行環境 | Node.js 24 LTS、npm workspaces、單一根 package-lock.json |
| 前端 | 現有 React、TypeScript strict、Vite、Tailwind、lucide-react、qrcode |
| 路由與公開內容 | React Router 7 Framework Mode，SSR、route loader、route meta |
| API 客戶端 | openapi-fetch |
| 遠端狀態 | TanStack Query；公開 SSR 內容由 route loader 管理 |
| 本地畫面狀態 | React state 與 hooks |
| 長文 | Tiptap 的基本開源套件，工具列與媒體選擇器由本專案完成 |
| 後端 | NestJS、Express adapter、TypeScript、設定驗證、DTO 驗證與角色 Guard |
| 資料 | PostgreSQL、Prisma 7、@prisma/adapter-pg、pg |
| API 文件 | @nestjs/swagger、OpenAPI、openapi-typescript |
| 登入 | express-session、PostgreSQL Session store、Argon2id |
| 郵件 | Nodemailer 封裝 SMTP transport；本機送到 Mailpit |
| 圖片 | Sharp，原檔與衍生圖分開 |
| 測試 | Vitest、@nestjs/testing、Supertest、Playwright |

實作時查核套件的穩定版本、engines 與 peer dependencies，鎖入 lockfile，記錄最後採用版本。React Router 相關套件用相同 7.x 版本；Nest 核心套件用相容主版；Prisma CLI、Client、adapter 使用相容的 7.x。避免透過不受控的 latest 安裝預覽主版。[NestJS Prisma 整合](https://docs.nestjs.com/recipes/prisma)

保留前端已驗證的主版，只有確實的相容需求才調整版本並記錄原因。後端使用獨立 tsconfig，支援 Nest 裝飾器與 metadata；不要直接複製前端的 erasableSyntaxOnly 設定。測試轉譯必須保留相同的裝飾器行為，並以實際 Nest DI 測試確認。

## 4. 系統架構

```mermaid
flowchart LR
  Browser["瀏覽器"] --> Web["apps/web：SSR 官網與 /admin"]
  Web --> API["apps/api：NestJS"]
  Browser --> Proxy["同源 /api 與 /media"]
  Proxy --> API
  API --> PG["PostgreSQL"]
  API --> Media["storage/media"]
  API --> Mail["Mailpit SMTP"]
```

### 4.1 公開、後台與預覽的資料邊界

- 官網 loader 向 Nest 的公開 API 取得已發布資料，SSR 產生內容、title、description、canonical、OG 與結構化資料。
- 後台與預約的查詢／更新交給 TanStack Query。route loader 與 Query 不為同一資料建立兩套互相競爭的快取。
- 公開 API 只回傳公開 DTO，排除聯絡個資、內部備註、草稿、帳號與歷史版本。
- 預覽使用獨立的已登入路由，套用官網元件，標示草稿；回應設 no-store、noindex，驗證登入與內容存取權限。
- 第一階段公開內容 API 與 SSR 使用保守的 no-store 策略；成功發布後下一次請求讀到新版本。資產檔採不可變識別碼。未來 CDN 快取須另外設計失效機制。
- 後台資料與預覽不進全域 SSR 快取；瀏覽器登出或切換帳號時清除私人 Query 快取。
- 建立 SSR API client 時使用固定的 INTERNAL_API_ORIGIN；需要登入的預覽才明確轉送本次 Cookie，不把使用者狀態放進伺服器全域 client。

React Router 支援 SSR、server loader 與 meta；公開頁可以沿用現有 React 元件。[渲染策略](https://reactrouter.com/7.18.7/start/framework/rendering)、[Route module](https://reactrouter.com/7.18.7/start/framework/route-module)

### 4.2 前端頁面

保留 `/`、`/about`、`/services`、`/services/:slug`、`/events`、`/events/:slug`、`/appointment`、`/contact` 與 404。新增 `/privacy` 作為待宮方確認的告知頁位置，以及 admin-spec.md 定義的後台路由。已發布的服務／活動 slug 固定，改標題不改既有網址。

公開單頁刷新、直接輸入詳細網址、上一頁與 hash 段落需正常。未知或下架項目回真正 404；API 失效回可理解的暫時失敗畫面與適當狀態碼，不能偽裝為無資料。

### 4.3 本機入口

- 官網與後台：`http://localhost:5173`。
- Nest API：`http://127.0.0.1:3000`。
- 瀏覽器的 `/api/*`、`/media/*` 由 web proxy 到 API，Cookie 對瀏覽器維持同源。
- Mailpit：`http://localhost:8025`；SMTP 1025。
- 正式 build 後的本機模式也提供同樣的 API／media 代理能力，不只在 Vite dev 有效。
- PostgreSQL 與 Mailpit 的主機 ports 綁定 127.0.0.1，使用各自 volume。

## 5. 檔案與責任位置

```text
nantiangong/
├─ apps/
│  ├─ web/
│  │  ├─ src/
│  │  │  ├─ root.tsx
│  │  │  ├─ routes.ts
│  │  │  ├─ pages/                 # 公開 route modules
│  │  │  │  └─ admin/             # 後台 route modules
│  │  │  ├─ components/
│  │  │  │  ├─ home/
│  │  │  │  ├─ appointment/
│  │  │  │  ├─ admin/             # 編輯器、媒體庫、表格、操作介面
│  │  │  │  ├─ layout/            # PublicLayout、AdminLayout
│  │  │  │  └─ ui/
│  │  │  ├─ hooks/                # 可在 admin/ 子目錄細分
│  │  │  ├─ data/                 # 固定 UI 常數；營運內容遷到資料庫
│  │  │  ├─ lib/                  # API factory、日期、Query keys、內容 renderer
│  │  │  └─ index.css
│  │  ├─ public/
│  │  ├─ react-router.config.ts
│  │  ├─ vite.config.ts
│  │  ├─ server.ts                # 本機正式 SSR 與同源代理入口
│  │  ├─ tsconfig.json
│  │  └─ package.json
│  └─ api/
│     ├─ src/
│     │  ├─ main.ts
│     │  ├─ app.module.ts
│     │  ├─ config/
│     │  ├─ database/             # Prisma、pool 與生命週期
│     │  ├─ common/               # HTTP error、Guard、驗證、request ID
│     │  ├─ modules/
│     │  │  ├─ auth/
│     │  │  ├─ admin-users/
│     │  │  ├─ booking-services/
│     │  │  ├─ slots/
│     │  │  ├─ appointments/
│     │  │  ├─ content/           # 依內容種類分 service、DTO、validator
│     │  │  ├─ media/             # 檔案 adapter 與 Sharp
│     │  │  ├─ mail/
│     │  │  ├─ audit/
│     │  │  ├─ ops/               # 本機維護／備份命令支援
│     │  │  └─ health/
│     │  └─ generated/prisma/     # 產生碼
│     ├─ prisma/
│     │  ├─ schema.prisma
│     │  ├─ migrations/
│     │  └─ seed.ts
│     ├─ prisma.config.ts
│     ├─ test/                   # 真實 DB／API 整合測試
│     ├─ tsconfig.json
│     └─ package.json
├─ packages/contracts/
│  ├─ openapi.json
│  ├─ src/generated/api.d.ts
│  ├─ src/index.ts
│  └─ package.json
├─ scripts/                      # 本機 setup、media import、backup、restore
├─ tests/e2e/
├─ assets/photo-index.csv
├─ assets/source/photos/         # 現有來源原檔，Git 忽略
├─ storage/
│  ├─ media/originals/
│  ├─ media/variants/
│  ├─ media/staging/
│  └─ backups/                   # 均為 runtime 資料，Git 忽略
├─ docs/
├─ compose.yaml
├─ .env.example
├─ package.json
└─ package-lock.json
```

不新增前端 features 分層。Controller 處理 transport、DTO 與身份，Service 實作業務與交易；複雜查詢才抽專用 repository，不建立每個 CRUD 的空轉抽象。媒體檔案操作透過小型 storage 介面封裝，本次實作 local adapter。

### 5.1 既有檔案遷移

| 現有位置 | 目標 |
| --- | --- |
| src/pages | apps/web/src/pages，作為 routes.ts 指向的 route modules |
| src/components、hooks、lib、index.css | 移到 web/src，保留合理命名並改為 SSR 相容 |
| src/main.tsx、App.tsx、index.html | 遷移到 Framework Mode 的 root、routes、client/server 入口與 head |
| src/data/site.ts、services.ts、deities.ts、events.ts | 轉為 seed／內容遷移輸入；公開頁改讀 API |
| src/data/appointment.ts | 從正式流程移除示範時段，測試 fixture 可保留 |
| src/hooks/usePageMeta.ts | 由 SSR meta／links 取代；不得只靠 useEffect 決定分享資訊 |
| public | 移到 apps/web/public；runtime 上傳檔不放進此目錄 |
| 舊 Vite／tsconfig／ESLint | 拆成 workspace 相容設定，前後端分別設定 |
| .github/workflows/deploy.yml | 本次保留；標明它是舊 SPA 部署流程，不作全端驗收依據，不新增 CI/CD |

## 6. 資料模型

這是必要邏輯模型；可因 Prisma 命名細節調整實際欄名，但不能刪除其行為、關聯與限制。主鍵採 UUID；資料庫使用 snake_case，以 Prisma map 對應 TypeScript 命名。具體時間用 timestamptz；日期型欄位才用 date。所有業務日期與顯示統一 Asia/Taipei。

### 6.1 核心資料表

| 表 | 必要欄位／用途 |
| --- | --- |
| admin_users | id、email_normalized UNIQUE、display_name、password_hash、role、status、auth_version、created_at、updated_at |
| admin_sessions | Session store 使用的 sid、sess、expire 與到期索引；資料結構符合採用 adapter |
| auth_tokens | user_id、purpose（INVITE／PASSWORD_RESET）、token_hash UNIQUE、expires_at、used_at、revoked_at |
| booking_services | id、code UNIQUE、content_entry_id UNIQUE、booking_enabled、special_date_only、allow_multi_slot（可連續預約多個時段，預設 false）、version |
| appointment_slots | id、starts_at、ends_at、capacity、is_open、version、created_by、updated_at |
| slot_services | slot_id＋service_id 複合主鍵，定義時段接受哪些服務 |
| appointments | id、reference UNIQUE、service_id、slot_id（第一個時段）、end_slot_id（最後一個時段；只占一個時段時與 slot_id 相同）、participant_name、phone_normalized、line_id、note、internal_note、status、version、建立時服務／時段快照（多時段時為整段起訖）、idempotency_key UNIQUE、request_hash、create_receipt、created_at、updated_at |
| appointment_slot_holds | appointment_id＋slot_id 複合主鍵；一筆預約占用的每個時段，名額依此計算。改期時整組替換；取消等終態保留原列，作為時段的預約紀錄 |
| appointment_logs | appointment_id、action、actor_id、變更前後狀態、變更前後的第一與最後時段（from／to_slot_id、from／to_end_slot_id）、reason、created_at |
| content_entries | id、kind、key、slug、draft_payload JSONB、draft_version、published_revision_id、review_requested_version／by／at、archived_at、created_at、updated_at |
| content_revisions | id、entry_id、revision_no、payload JSONB、created_by、created_at；發布與明確版本 checkpoint 使用不可變快照 |
| content_media_refs | entry_id、scope（DRAFT／REVISION）、revision_id、field_path、media_id；可追查草稿與版本引用 |
| content_entry_refs | entry_id、scope、revision_id、field_path、target_entry_id；追蹤首頁精選、主祀等內容引用，scope 規則同媒體引用 |
| media_assets | id、original_filename、storage_key、mime、bytes、width、height、sha256、名稱、分類、標籤、預設 alt／焦點、status、version、created_by、trashed_at、created_at、updated_at |
| media_variants | media_id、variant、storage_key、width、height、mime、bytes；UNIQUE(media_id, variant) |
| audit_logs | actor_id、resource_type／id、action、變更欄位與必要差異、request_id、created_at |
| maintenance_runs | backup／restore／media-import 的 id、狀態、時間、結果、manifest 路徑、發起者；不存敏感連線資訊 |

密碼、Token、完整 Session JSON、SMTP 憑證不出現在 API DTO 或 audit 差異內。預約紀錄保留操作所需差異，不把每次完整姓名電話再複製進 log。

### 6.2 內容種類與結構

| kind | 筆數／資料 |
| --- | --- |
| HOME | 單筆：hero、標語、區塊照片、固定 section 的顯示與順序 |
| TEMPLE | 單筆：宮名、宗派、宗旨、沿革、主祀引用等共同介紹；祖廟由該主祀公開資料取用 |
| SITE_SETTINGS | 單筆：電話、LINE、地址拆分、地圖查詢、交通、開放時間文字、停車、預設 SEO／OG、告知文字與 booking policy |
| SERVICE | 多筆：slug、名稱、代表字、簡介、長文、適用情況、準備事項、時間、費用文字、圖片、公開順序 |
| EVENT | 多筆：slug、標題、日期／時間、地點、摘要、長文、報名說明、封面、公開順序／SEO |
| DEITY | 多筆：姓名、分類 MAIN／COMPANION／GUARDIAN、介紹、照片、順序；主祀另有奉祀數量與祖廟 |
| PRIEST | 多筆：姓名、法號、宗派、經歷、照片、顯示順序與首頁精選 |

JSONB 只用於經過型別與 runtime schema 驗證的內容 payload。每個 kind 定義獨立 DTO、OpenAPI schema 與驗證；API 邊界以 unknown 驗證後轉成明確型別，不能把任意 JSON 當內容保存。預約、帳號、時段仍是明確關聯欄位。

服務的 public 介紹與 booking_services 是不同責任；新服務預設未發布且不開放預約。其 booking code／身份建立後穩定，改文案不換 id。排序屬內容的一部分，必須經發布生效；多筆排序以同一交易更新發布版本。

### 6.3 關聯與限制

- 時段 ends_at > starts_at、capacity >= 1；所有 slots 是同一組接待資源。
- 時段區間以 [start, end) 判斷，允許前後相接，禁止重疊；用 PostgreSQL exclusion constraint 或等效的資料庫保證防止併發建立重疊。
- 一筆預約占用的時段必須依時間前後相接（下一個時段的開始等於上一個的結束）、在同一個台北日期內（不跨午夜），而且都接受該預約的服務；由建立與改期的交易檢查。
- 對 slot_id＋status、end_slot_id、appointment_slot_holds 的 slot_id、service_id、created_at、預約 reference、查詢用電話，以及內容 kind／slug、audit 時間建立必要索引。
- content_entries 的 published_revision 必須屬於該 entry；revision_no 在 entry 內唯一。
- DRAFT media ref 只能指目前草稿；REVISION ref 必須指同 entry 的版本。使用 partial unique indexes 表達 draft／revision 各自 field_path 的唯一性，避免 NULL 破壞唯一限制。
- content_entry_refs 由後端從驗證後的 payload 產生，同樣分草稿與版本；發布時驗證引用對象可公開。仍被目前公開內容引用的對象，下架／封存前須先更新來源；歷史引用保留身份但不阻止單純下架。
- 公開資料依 published_revision 取得；公開活動的時間篩選與排序也讀發布版本，不能讀尚未發布的 draft 值。
- 歷史預約與內容版本使用 restrictive 外鍵或保留身份，不以 cascade 刪除營運歷史。
- PostgreSQL 約束由 migration 管理；ORM 無法直接描述的限制以 SQL migration 建立。[PostgreSQL 約束](https://www.postgresql.org/docs/current/ddl-constraints.html)
- 多時段預約由 migration `20261210000000_booking_multi_slot` 加入 allow_multi_slot、end_slot_id、appointment_slot_holds 與紀錄的 from／to_end_slot_id；既有預約與紀錄一律補成單一時段（end_slot_id 等於 slot_id，各占自己的 slot_id 一筆）。

## 7. 預約與名額規則

### 7.1 初版營運預設

| 規則 | 初版 |
| --- | --- |
| 一筆預約 | 一位接受服務的人；預設占一個時段的一個名額。同行者不另記為服務對象 |
| 連續多個時段 | 服務開啟「可連續預約多個時段」（allow_multi_slot，預設關閉）時，一筆可從開始時段起占同一天前後相接的多個時段，涵蓋的每個時段各占一個名額；初版只規劃為命盤論事開啟。關閉只影響新申請 |
| 聯絡方式 | 姓名與電話必填，LINE ID／備註選填；家人可共用電話 |
| 可預約日期 | 明天起 30 天，Asia/Taipei，公開窗口可由主管調整 |
| 時段 | 宮方手動建立，預設 capacity=1，可調整；不根據農曆自動推算特殊日。以小時計的服務建立一小時一個的時段，再用複製擴到其他日期 |
| 特殊服務 | 只顯示明確加入該服務的時段 |
| 待確認 | 立即占名額，超過 24 小時顯示提醒，不自動失效 |
| 正式成立 | 宮方手動確認 |
| 聯繫 | 宮方人工電話／LINE；LINE ID 不視為可推播的身分識別碼 |
| 取消／改期 | 聯繫宮方，由後台操作並寫紀錄 |
| 公開成功頁 | 顯示申請編號與「待宮方確認」；編號本身不授予查閱或修改權限 |

姓名限 30 字、LINE ID 50 字、民眾備註 300 字，沿用現有規則。電話正規化處理空白、括號、連字號與 +886，前端與後端使用相同的可接受規則。內部備註另設合理上限。日期、時段、服務是否有效均由後端重新檢查。

### 7.2 狀態機

| 目前狀態 | 允許操作與結果 |
| --- | --- |
| PENDING | 確認→CONFIRMED；不受理→REJECTED；取消→CANCELLED；改期→仍為 PENDING |
| CONFIRMED | 完成→COMPLETED；取消→CANCELLED；改期→PENDING，需重新確認 |
| COMPLETED | 終態，保留紀錄 |
| CANCELLED | 終態；需要重新預約時建立新筆 |
| REJECTED | 終態；需要重新申請時建立新筆 |

占用狀態為 PENDING、CONFIRMED。完成僅可對已開始的時段操作；過期的 PENDING 不自動轉狀態，供宮方人工處理。取消、不受理與改期須填原因。終態重複操作拒絕或以明確的冪等結果回覆，不能重複釋放名額。

### 7.3 交易與併發

採「鎖住時段，再計數有效預約」策略，不另存容易漂移的 remaining_count：

1. 開始資料庫交易，檢查並鎖定必要的服務／發布身份；預約允許條件變更採相容的鎖定順序。
2. 用參數化 SQL 對這筆申請涵蓋的所有時段（依 id 排序）SELECT FOR UPDATE；只占一個時段時就是該時段。
3. 在鎖內再次檢查 idempotency、服務已發布且可預約、多個時段時服務允許連續預約；每個時段都要前後相接、開放、在日期窗口內且接受該服務。
4. 每個時段各自計數被 PENDING＋CONFIRMED 預約占用的數量（appointment_slot_holds），全部低於 capacity 才建立 PENDING 與占用紀錄；任一時段不符整筆不建立。
5. 同交易寫入申請、建立回執與 appointment log，成功 commit 後才回成功。

PostgreSQL row lock 可序列化同一時段的修改；單純「先查剩餘、再 insert」或只包 transaction 都不足以表達這個規則。[鎖定說明](https://www.postgresql.org/docs/current/explicit-locking.html)

所有會影響名額的路徑都遵守此協定，包括取消、拒絕、完成、改期、名額調整、關閉及允許服務的修改。涉及多個時段時依 id 排序鎖定，再鎖既有預約並檢查 expectedVersion，避免不同操作以相反順序形成死鎖。

- 改期在同一交易鎖原本占用與新安排的所有時段、重新驗證服務與容量；新安排可改時段數（slotCount）。任何一個新時段失敗時原預約及名額保持原樣。
- 新舊時段重疊時同一時段只鎖一次，容量檢查扣除該筆原占用，避免把自己判成額滿；新的服務仍須被每個時段接受。原本已占用的時段不受「已關閉／已開始」限制。
- 服務關閉連續預約後，維持原服務的既有多時段預約改期時可保留或縮短原本的時段數，不能加長。改期未帶 slotCount 時維持目前的時段數。
- 時段目前被預約占用（含多時段預約的中間時段、終態預約），或曾是改期前後的第一／最後時段時，起訖時間固定；透過改期移動預約，不直接改時段時間。
- capacity 不得降到目前有效預約數以下；連續占用到此時段的多時段預約也算。
- 關閉時段停止新申請，既有預約仍保留；移除時段服務前處理受影響的有效預約，包括涵蓋此時段的多時段預約。
- 下架／暫停服務停止新申請，已有預約保留供宮方處理，不自動取消。
- 死鎖／序列化重試只限可重試的資料庫錯誤，採有限次數；驗證失敗不盲目重試。

### 7.4 重複送出

前端同一次提交使用 UUID Idempotency-Key，網路重試沿用同 key；改動 payload 則建立新 key。後端對正規化 payload 計算 request_hash，UNIQUE key 處理併發。slotCount 只在大於 1 時納入 hash，單一時段申請的 hash 與加入多時段前相同，既有 key 重送不受影響：

- 相同 key、相同 hash：回傳同一建立回執，不能再次扣名額。
- 相同 key、不同 hash：409 IDEMPOTENCY_CONFLICT。
- 唯一性競爭須在交易外讀回並比較；不能把正常重試誤判成 SLOT_FULL。
- 回執只含建立當下的編號、申請狀態與申請項目，不回傳目前私人詳細資料。
- 防重範圍是同一次提交；不以電話或姓名做唯一鍵，也不宣稱可辨識所有人工重新填寫。

## 8. 內容版本、發布與編輯器

- 工作草稿存 draft_payload／draft_version；autosave 更新工作草稿，明確儲存與發布可建立不可變 checkpoint，避免每次按鍵生成歷史版本。
- 使用 expectedVersion 比較更新；衝突回 409 EDIT_CONFLICT，保留本機輸入供比對與重新載入。
- 送審記錄對應的 draft_version；送審後再次編輯，清除過期送審標記。
- 發布由主管發起，帶 expectedVersion；驗證欄位、媒體 READY、連結與 payload schema，交易內建立 revision、媒體引用、更新 published pointer、寫 audit。
- 發布、下架、封存、還原與排序也遞增 entry 的 draft_version，讓舊畫面的 expectedVersion 失效；發布後清除過期送審標記。
- 已發布資料與正在編輯的草稿分開；預覽、autosave、送審都不改公開版本。
- 下架清除公開 pointer 並保留版本；restore 將指定版本複製到新工作草稿，不直接修改官網。
- 已初始化的 HOME／TEMPLE／SITE_SETTINGS 保留公開核心資料，不提供整筆下架／封存；以發布新版或設定區塊顯示取代，避免官網共同資料消失。
- Tiptap 儲存限制節點的 JSON，支援段落、h2/h3、粗體、斜體、清單、連結及受控媒體節點；短欄位維持一般表單。
- 後端驗證節點、深度、長度、attributes、URL scheme 與 media ID。前台以同一套 allowlist renderer 輸出 React 元件，拒絕任意 script、style、iframe 與原始 HTML。
- 預覽與官網使用同一 renderer；編輯器在後台延遲載入。SSR 下依 Tiptap 建議延後編輯器初始化。[Tiptap React](https://tiptap.dev/docs/editor/getting-started/install/react)

各 kind 的欄位、列表與操作詳見 admin-spec.md，尤其是首頁排序、跨頁共用宮名／聯絡資訊的發布一致性。

## 9. 帳號與權限

- SUPERVISOR：完整內容與營運權限、發布／下架／還原、帳號／角色管理、敏感匯出及維護。
- ADMIN：預約與時段操作、編輯／送審／預覽內容、上傳與整理媒體；不能發布、管理別人帳號或執行維護。
- 第一位主管由本機互動指令建立，無預設密碼，不在 seed／README 放真實密碼。
- 邀請帳號預設 ADMIN，主管可指定角色；24 小時單次連結設定初始密碼後啟用。
- 重設連結有效 30 分鐘、單次使用，Token 用安全亂數，資料庫只存 SHA-256 hash，重送撤銷舊憑證。
- 密碼以 Argon2id 儲存，參數採受支援且符合現行建議的設定；不得明碼或可還原加密。[密碼儲存依據](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- Session 存 PostgreSQL，透過成熟 adapter 管理，不使用正式流程的記憶體 store。8 小時絕對期限，登入重建 session ID，Cookie HttpOnly、SameSite=Lax；本機 HTTP 與日後 HTTPS 設定分開。[NestJS Session](https://docs.nestjs.com/techniques/session)、[PostgreSQL store](https://github.com/voxpelli/node-connect-pg-simple)
- 所有私人請求查帳號狀態與 auth_version；停用、角色變更、密碼重設令舊 session 立即失效。
- 使用 Cookie 的登入與後台變更端點實作 CSRF token 與 Origin 檢查；API client 統一附帶 token，重新登入更新。
- 登入、邀請、忘記密碼及公開預約有可設定限流；本機初版可用單程序 limiter，未來多副本須另外處理。
- 忘記密碼回覆一致，避免透露帳號存在；登入錯誤也採一致訊息。
- 在交易中保護最後一位啟用主管，不能被停用、降級或透過帳號狀態變更間接移除；處理多名主管同時操作的競爭。
- 主管邀請／重送寄信有明確結果與可重試途徑；寄信在資料交易之外執行，失敗不顯示成已成功寄送。公開忘記密碼維持「若符合條件將寄送」的中性回覆，寄信失敗記伺服器紀錄並允許重試，不因帳號存在與否回不同訊息。
- 本機備份／還原等維護指令不暴露為一般網頁可呼叫的 shell API。

## 10. 媒體儲存與處理

- 原始 assets/source 是素材來源，不直接當 runtime 媒體庫。匯入選定清單到 storage/media，原始來源保持原樣。
- 本機匯入以 manifest 中的相對路徑與 SHA-256 驗證；限制在來源目錄內，拒絕路徑跳脫，不提供可讀任意伺服器路徑的公開 API。
- 上傳支援 JPEG、PNG、WebP。驗證實際解碼結果、尺寸與上限，不只看副檔名；初版每張上限 75 MiB，像素上限可設定並涵蓋現有素材。
- 使用 staging、限制處理併發，避免 61 張大圖同時讀進記憶體；處理成功後才標 READY，失敗可重試或清理。
- SHA-256 辨識相同原檔；相同內容回既有媒體或明確提示，不能無聲覆蓋已有檔案。
- Sharp 自動轉正，產生約 400／960／1600／2400 長邊的 WebP 衍生圖，不放大小圖。記錄實際尺寸；原檔保留。[輸出](https://sharp.pixelplumbing.com/api-output/)、[方向處理](https://sharp.pixelplumbing.com/api-operation/)
- 焦點以 x/y 0..1 保存，在各用途預覽裁切結果；每次內容引用可覆寫焦點與 alt，隨內容版本發布。
- 發布時將該用途實際採用的 alt／焦點固化進 revision；修改媒體庫的預設值只影響後續選用，不能繞過發布直接改已公開用途。
- 檔案以不可變 media ID／variant 取用，換圖產生新 asset，不覆寫同一 URL 的既有位元內容。
- 原檔下載限已授權管理員。草稿專用衍生圖也需要登入；匿名媒體端點只提供目前已發布內容引用的 READY 圖，檢查權限後才處理條件快取。
- 任一草稿或保留版本仍引用的照片不可刪除；未引用項目可回收與還原。永久刪除限主管，須再次確認、檢查引用與維護鎖，並留結果紀錄。
- 草稿儲存、發布與媒體回收／purge 以一致順序鎖定媒體，在鎖內更新或檢查引用；不能在交易外先查未引用再直接刪檔。內容間引用的發布／下架也須防止併發產生失效的公開關聯。
- PostgreSQL 存 metadata／引用，檔案存 local adapter。將來改雲端 adapter 不改內容 payload 的 media ID。

## 11. API 規格與型別

### 11.1 統一格式

前綴 `/api/v1`，JSON 使用 camelCase。單筆回傳 `{ data: ... }`，列表回傳 `{ data: [...], meta: { page, pageSize, total } }`，預設 20、上限 100、穩定排序。日期時間採含時區的 ISO 8601；UI 轉台北時間。

錯誤格式：

```json
{
  "error": {
    "code": "SLOT_FULL",
    "message": "此時段名額已滿，請重新選擇",
    "fieldErrors": {},
    "requestId": "request-id"
  }
}
```

錯誤包括 VALIDATION_ERROR、UNAUTHENTICATED、FORBIDDEN、NOT_FOUND、SLOT_FULL、SLOT_CLOSED、SERVICE_UNAVAILABLE、INVALID_TRANSITION、EDIT_CONFLICT、IDEMPOTENCY_CONFLICT、MEDIA_IN_USE、LAST_SUPERVISOR、RATE_LIMITED。使用適當 HTTP 400／401／403／404／409／429／5xx；不把業務失敗包成 200。對前端隱藏 stack、SQL 與憑證。

### 11.2 必要端點

| 方法與路徑（省略 /api/v1） | 用途／權限 |
| --- | --- |
| GET /public/site | 已發布 HOME、TEMPLE、SITE_SETTINGS 的公開聚合 |
| GET /public/services、/public/services/:slug | 已發布服務；含衍生的可預約狀態與是否可連續預約多個時段 |
| GET /public/events、/public/events/:slug | 已發布活動，分即將／過去 |
| GET /public/deities、/public/priests | 已發布介紹 |
| GET /slots?serviceId=&from=&to= | 公開窗口內的時段與剩餘名額，不含申請人 |
| POST /appointments | 建立申請，要求 Idempotency-Key。選填 slotCount（1–24，預設 1）：從 slotId 起連續占用的時段數。服務不允許連續預約卻大於 1 回 VALIDATION_ERROR；後面的時段不相接、不接受該服務、關閉或在窗口外回 SLOT_CLOSED；任一時段額滿回 SLOT_FULL。回執的時間為整段起訖 |
| GET /auth/csrf | 初始化 CSRF 保護 |
| POST /auth/login、/auth/logout、/auth/logout-all | 管理員登入／登出 |
| GET /auth/me | 目前管理員、角色與可用操作 |
| POST /auth/change-password | 本人變更密碼 |
| POST /auth/forgot-password、/auth/reset-password | 重設流程 |
| POST /auth/accept-invite | 接受有效邀請與設定密碼 |
| GET /admin/dashboard | 營運／內容摘要 |
| GET /admin/appointments、/:id、/:id/logs | 查詢、詳細與紀錄 |
| PATCH /admin/appointments/:id/status | expectedVersion、目標狀態、原因 |
| PATCH /admin/appointments/:id/reschedule | expectedVersion、serviceId、slotId（新的第一個時段）、選填 slotCount（未提供時維持目前的時段數）、原因 |
| PATCH /admin/appointments/:id/notes | expectedVersion、內部備註 |
| GET /admin/appointments/export.csv | 主管匯出篩選結果，有筆數上限與 audit |
| GET／POST /admin/slots | 列表／新增 |
| GET /admin/slots/:id | 取得時段詳細與目前使用情況；有效預約含連續占用到此時段的多時段預約及其整段時間 |
| PATCH /admin/slots/:id | 時段容量、開關、允許服務與限制檢查 |
| POST /admin/slots/copy | 將選定空白設定複製到指定日期，逐項回報衝突 |
| GET /admin/booking-services | 包含未發布／停用服務的後台設定列表 |
| GET／PATCH /admin/booking-services/:id | 預約政策（bookingEnabled、specialDateOnly、allowMultiSlot），與內容發布分開 |
| GET／POST /admin/content/:kind | 該種類的後台列表／建立 |
| GET /admin/content/:kind/:id | draft、版本與目前公開狀態 |
| PUT /admin/content/:kind/:id/draft | expectedVersion＋型別化 payload |
| POST /admin/content/:kind/:id/submit | 送審該草稿版本 |
| POST /admin/content/:kind/:id/publish | 主管發布指定 expectedVersion |
| POST /admin/content/:kind/:id/unpublish | 主管下架，填原因 |
| POST /admin/content/:kind/:id/archive | 主管封存；單筆設定不能直接封存 |
| POST /admin/content/:kind/:id/unarchive | 主管解除封存，回草稿，不直接公開 |
| GET /admin/content/:kind/:id/revisions | 列出保留版本 |
| POST /admin/content/:kind/:id/restore | 主管將選定版本還原為新草稿 |
| POST /admin/content/:kind/publish-order | 主管發布多筆排序，交易內驗證版本 |
| GET／POST /admin/media | 搜尋媒體／上傳 |
| GET／PATCH /admin/media/:id | metadata 與版本檢查 |
| GET /admin/media/:id/usages、/:id/original | 引用位置／授權原檔 |
| POST /admin/media/:id/retry、/:id/trash、/:id/restore | 重試處理／回收／還原 |
| DELETE /admin/media/:id | 主管永久刪除符合條件的回收項目 |
| GET／POST /admin/users | 主管列表／邀請 |
| PATCH /admin/users/:id | 主管修改角色／狀態／顯示名稱 |
| POST /admin/users/:id/resend-invite、/:id/revoke-sessions | 主管操作 |
| GET /admin/audit-logs | 主管查所有範圍；一般管理員僅授權營運／內容紀錄 |
| GET /health/live、/health/ready | 程序／資料庫與必要依賴可用性 |

Preview 的 web 路由另在 admin-spec.md；後端讀取 preview 使用已授權的 content draft 端點，不建立匿名草稿公開 API。`/media/:id/:variant` 與 `/sitemap.xml`、`/robots.txt` 是同源內容端點，分別遵守媒體權限與公開內容規則。

### 11.3 產生流程

Nest DTO／顯式回應 DTO → OpenAPI JSON → openapi-typescript → contracts → openapi-fetch。Content kind 的 payload 用 oneOf／discriminator 定義完整輸入與回應，保留 runtime 驗證。

- 產生碼只放 generated，不手改；共用常數／薄型別別名可放 contracts/src/index.ts。
- OpenAPI 匯出可在不連正式 DB、不啟動排程、不寄信的情況執行。
- contracts:check 重新產生並比較，發現規格／產生碼漂移就失敗。
- 規格產生不包含啟動時間或不穩定排序；相同程式須產生相同規格，避免假性漂移。
- 前端不得 import Prisma model、Nest Service 或伺服器環境變數。
- Swagger 開發時啟用；部署環境預設關閉或另以 middleware 保護文件與 JSON 路徑。[OpenAPI](https://docs.nestjs.com/openapi/introduction)、[型別產生](https://openapi-ts.dev/introduction)、[API client](https://openapi-ts.dev/openapi-fetch/)

## 12. 初始資料與原內容遷移

1. 以目前 src/data 作為已知事實來源，保留六個服務 code 與原 slug。
2. 把已知宮名、聯絡方式、神明姓名、祖廟與道長姓名匯入對應 entry；共同資訊集中，前台不再保留重複硬編碼。
3. 經確認的既有內容可建立初始發布版本；deities.draft 等明確未審閱文字只進草稿，不能直接變正式介紹。
4. 未確認的費用、時間、經歷保留空值，官網沿用適當的洽詢提示。
5. officialEvents 目前為空；demoEvents 不當正式公告匯入。獨立 demo seed 可以在本機建立清楚標示的示範內容，禁止默認公開真實化。
6. 首頁、Header、Footer、QR Code、地圖、JSON-LD、SEO 共同使用已發布設定，修改電話／LINE 不遺留舊值。
7. seed 依穩定 key 做建立或補缺，不覆寫管理員已編輯資料；再次執行不產生重複版本、帳號或服務。
8. import photos 只匯入清單實際存在且校驗成功的檔案，清楚回報成功、重複與失敗。人物與神明身分維持人工分類。
9. 初始化不建立未經授權的主管帳密；透過 admin:bootstrap 完成。

## 13. 本機環境、指令與備份

### 13.1 環境設定

根 .env.example 提供非敏感範例與用途，實際 .env、憑證、runtime 檔與備份加入忽略。前端只接收必要的公開設定；DATABASE_URL、SESSION_SECRET、SMTP 憑證不使用 VITE_ 前綴。

至少包含 NODE_ENV、DATABASE_URL、TEST_DATABASE_URL、APP_ORIGIN、INTERNAL_API_ORIGIN、API_PORT、WEB_PORT、SESSION_SECRET、SMTP_HOST／PORT／SECURE／USER／PASSWORD、MAIL_FROM、MEDIA_ROOT、BACKUP_ROOT 與媒體限制。使用明確的 workspace root 解析路徑，不依任意啟動 cwd 改變資料位置。

SMTP 由 mail service 與 Nodemailer 包裝，本機指到 Mailpit；真實供應商將來由設定接入。[Mailpit](https://mailpit.axllent.org/docs/)、[SMTP transport](https://nodemailer.com/smtp)

### 13.2 必須提供的根指令

以下是 Claude 必須實作的介面，並非目前已存在的指令：

| 指令 | 行為 |
| --- | --- |
| npm ci | 安裝 lockfile 指定依賴 |
| npm run infra:up／infra:down | 啟停開發 PostgreSQL、Mailpit；down 不刪 volume |
| npm run db:generate | 產生 Prisma Client |
| npm run db:migrate | 在本機 DB 套用既有 migrations |
| npm run db:migrate:dev | 開發者修改 schema 後產生／驗證新 migration |
| npm run db:seed | 可重入的正式結構與已知內容初始化 |
| npm run db:seed:demo | 額外、明確的本機展示資料 |
| npm run admin:bootstrap | 互動建立首位主管，隱藏密碼輸入 |
| npm run media:import -- --manifest assets/photo-index.csv | 校驗、匯入與回報 |
| npm run contracts:generate／contracts:check | 產生／確認 API 型別 |
| npm run dev | 同時啟動 web、API，正常關閉子程序 |
| npm run lint／typecheck | workspace 的完整檢查 |
| npm test | 單元測試 |
| npm run test:integration | 真實 PostgreSQL API／交易測試 |
| npm run test:e2e | 本機瀏覽器流程測試 |
| npm run build | 按依賴順序建置 contracts、API、web SSR |
| npm start | 啟動 build 後的本機完整系統 |
| npm run backup -- --output storage/backups/NAME | 匯出 DB、媒體與 manifest |
| npm run restore -- --input storage/backups/NAME | 明確確認後，在指定本機環境還原 |
| npm run check | 型別、lint、contracts 漂移及單元測試 |

只靠 build 工具轉譯不等於型別檢查；typecheck 必須執行 TypeScript 與 route typegen。整合／E2E 的測試 DB 使用獨立 Compose profile／database 與目錄，測試入口確認它不是開發 DATABASE_URL，測試清理不碰開發 volume。

### 13.3 備份與還原

備份資料夾包含 pg_dump 檔、媒體原檔與 variants、相對路徑／SHA-256 manifest、schema／app 版本與建立時間，不匯出 SMTP／Session secret。

- 備份先取得一致的 DB snapshot，再複製其所需媒體；過程禁止永久 purge，媒體內容不可原地覆寫。
- 失敗不得標示為成功備份；完成後核對 manifest，記 maintenance run。
- 還原先驗證版本、檔案完整性與目標為指定本機環境，先建立目標現況備份；需要明確確認才覆寫。
- 匯入後登出既有 sessions、撤銷未用登入憑證，驗證資料與媒體關聯。
- 至少在獨立測試 DB／目錄完成一次「建立內容與預約→備份→還原→核對」。
- 若需要 pg 工具，可透過 Compose 的 PostgreSQL 容器執行；用參數陣列呼叫程序，不把路徑／帳密拼接成 shell。

## 14. 撰寫與前端品質

- 兩格縮排、單引號、不加分號；英文命名、繁體中文註解，解釋規則與原因。
- React 元件 PascalCase，函式／變數 camelCase；Nest 檔案用 appointments.service.ts 形式。
- TypeScript strict；API／外部資料先驗證，避免 any、任意型別斷言、吞掉錯誤與巨大元件。
- 頁面負責組合與 route 資料；共用欄位、表格、媒體 picker、狀態提示放 components。專用元件就近置於對應 components 子目錄。
- 狀態明確包含 loading、empty、error、success、dirty／saving、conflict；失敗保留輸入。
- 切換服務清除不相容時段；日期變更清除時段；送出中防連點，失敗可重試。
- 鍵盤、焦點、標籤、錯誤聚焦、對話框、手機導覽完整；減少動態設定仍有效。
- 公開頁保留紙色、朱紅、直書與襯線字；後台沿用色系，以橫排與操作清楚為主。
- Tiptap、後台大型元件延遲載入；官網不載入整套編輯器。圖片用 srcset／sizes、正確比例與載入失敗替代狀態。
- SSR 不在 render 或 module 初始化直接依賴 window、document、localStorage。首屏資料與時間在 hydration 前保持一致。
- sitemap 只列已發布公開網址；preview／admin／token 頁 noindex。canonical 用設定的 APP_ORIGIN，不能硬寫 localhost 作正式網址。
- 初版本機 base 使用 /；原 /nantiangong/ 留在舊部署背景說明，未來需要子路徑再統一設定與測試。

## 15. 測試與交付門檻

| 測試群組 | 必須驗證 |
| --- | --- |
| 名額 | 最後一名額的平行申請、不同服務共用容量、取消／拒絕與改期競爭、連續多個時段的申請與改期 |
| 防重 | 相同 key 重試、併發同 key、同 key 不同 payload、家人共用電話 |
| 時段 | 特殊日映射、台北跨日、重疊時段競爭、容量下調、關閉後既有預約 |
| 身分 | 未登入／錯角色、CSRF、到期／撤銷 session、登入限流 |
| 帳號 | 邀請、重設一次性／到期、寄信失敗重試、最後主管的併發保護 |
| 內容 | 草稿隔離、預覽權限、發布後 SSR／SEO、排序發布、舊版還原、衝突 409 |
| 媒體 | 真實解碼、重複檔、處理失敗、原檔權限、引用刪除限制、焦點與 variants |
| 備份 | DB 與媒體還原後資料、版本、引用可用，舊登入失效 |
| 瀏覽器 | 四步預約、主管發布、一般管理員送審、媒體選圖、手機／鍵盤流程 |
| 建置 | 全新初始化、正式 build／start、直接開網址、公開 SSR HTML 與 API 錯誤頁 |

整合測試必須使用實際 PostgreSQL，不用記憶體計數或 SQLite 代替鎖定語意。以少量能驗證真實行為的測試為主，不堆砌只測元件存在或重複實作的測試。[Nest 測試](https://docs.nestjs.com/fundamentals/testing)、[Playwright](https://playwright.dev/docs/intro)

完成條件：

1. 全部範圍內頁面及操作接上 API 與 DB，沒有示範成功、空按鈕或關鍵 TODO。
2. lint、typecheck、contracts:check、單元、整合、E2E 與 build 通過。
3. 本機正式模式仍能預約、發布、管理帳號、選圖與重設密碼。
4. 實際跑過初始化、素材匯入及備份還原；記錄環境、命令、結果與必要人工確認項。
5. 更新 README 的安裝／啟動／主管初始化／Mailpit／測試／備份說明，以及 docs/verification.md 的實際驗收結果；不將計畫或未執行項填成通過。
6. 對照 admin-spec.md 每個模組與驗收 ID 交付清單，正式資料／上雲暫定事項另列。

## 16. 實作順序

| 階段 | 內容 | 階段出口 |
| --- | --- | --- |
| M1 | workspaces、目錄遷移、Node／env／Compose、SSR shell | 舊官網可啟動、lint／型別／build 可跑 |
| M2 | migrations、Prisma、seed、auth／Session／主管 bootstrap／Mailpit | 登入、邀請、重設與權限整合測試 |
| M3 | 公開預約 API、slots、共同名額交易、後台預約／時段 | 真 DB 的併發與冪等測試通過 |
| M4 | content entries／revisions、各 kind DTO、草稿／發布／audit | API 能完成草稿到發布及版本還原 |
| M5 | 媒體 storage／Sharp／匯入／引用限制、後台媒體庫 | 61 張素材有可追蹤匯入結果，picker 可用 |
| M6 | Tiptap、完整內容表單／排序／預覽、官網 SSR 資料遷移 | 後台發布後公開 HTML／SEO 更新 |
| M7 | 完整管理員頁、總覽、紀錄、匯出、備份還原與 UX | 全模組可操作，恢復流程可重現 |
| M8 | E2E、手機／鍵盤、正式模式驗收與文件更新 | 對照三份規格全部交付並提供驗收紀錄 |

階段可以交錯整合，但不得以 M3 預約完成作為整個專案結案。跨階段維持可啟動狀態，修正失敗後再推進；不在本次加入雲端部署與 CI/CD。
