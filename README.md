# 南天宮道士壇・禾光道室 網站

官網、線上預約與管理後台的本機全端系統。同一個 Git 倉庫以 npm workspaces 管理：

| 目錄 | 內容 |
| --- | --- |
| `apps/web` | React 19、Vite、Tailwind 4、React Router 7 Framework Mode（SSR）。官網與 `/admin` 後台都在這裡 |
| `apps/api` | NestJS（Express）、Prisma 7、PostgreSQL。所有 API 前綴 `/api/v1` |
| `packages/contracts` | 由 API 產生的 OpenAPI 規格與 TypeScript 型別，前端以 openapi-fetch 呼叫 |

瀏覽器只連 web（預設 `http://localhost:5173`）。web 伺服器把 `/api/*` 與 `/media/*` 同源代理到 API（預設 `http://127.0.0.1:3000`），所以登入 Cookie 對瀏覽器來說是同源的。開發模式（Vite）與正式模式（`node server.ts`）使用同一份代理設定。

規格文件在 `docs/`：[implementation-plan.md](docs/implementation-plan.md)（技術與資料）、[admin-spec.md](docs/admin-spec.md)（後台功能與驗收）、[claude-handoff.md](docs/claude-handoff.md)（執行規則）、[verification.md](docs/verification.md)（驗收紀錄）、[test-report-2026-12-12.md](docs/test-report-2026-12-12.md)（測試全面檢查報告）、[manual-test-checklist.md](docs/manual-test-checklist.md)（真機實測清單）。

## 1. 系統需求

- **Node.js**：`^22.18.0 || >=24.0.0`（見 `package.json` 的 engines）。web 的正式入口（`node server.ts`）與 E2E 的啟動腳本由 Node 直接執行 TypeScript，Node 22 從 22.18 起才預設支援。
- **npm**：lockfile 由 npm 11 產生，npm 10 也能 `npm ci`。
- **Docker Desktop**：PostgreSQL 與 Mailpit 以 Docker Compose 執行（Windows 需啟用 WSL 2 後端）。不需在本機安裝 PostgreSQL 或 `pg_dump`；備份還原透過容器內的工具執行。
- 照片素材：已整理在 `assets/source/photos/`（61 張），由 `assets/photo-index.csv` 校驗後匯入。`assets/source/` 不納入 Git，在新環境需另外把這 61 張複製到此處。原始 ZIP 與 MOV 已不在 repo 中，`.gitignore` 仍保留排除規則。

## 2. 安裝

```bash
npm ci
```

只依 `package-lock.json` 安裝，不更新版本。

## 3. 環境設定

複製範例後依需要修改。`.env` 不納入版控。

```bash
cp .env.example .env               # Git Bash
Copy-Item .env.example .env        # PowerShell
```

所有程式（API、web、Prisma CLI、測試）都讀**專案根目錄**的 `.env`；已存在的環境變數優先於檔案內容。相對路徑一律以專案根目錄為基準，與從哪個目錄執行指令無關。

| 變數 | 用途 |
| --- | --- |
| `NODE_ENV` | 開發流程用 `development`。`npm start` 的 API 與 web 不看這個值，一律以 `production` 執行；`production` 會拒絕範例 `SESSION_SECRET` |
| `APP_ORIGIN` | 瀏覽器看到的對外網址（只能是 origin）。用於 canonical、OG、sitemap、Email 連結與 CSRF 的 Origin 檢查 |
| `WEB_PORT` | web 伺服器 port（開發與正式模式相同） |
| `API_HOST`、`API_PORT` | API 監聽位址；預設只綁 `127.0.0.1` |
| `INTERNAL_API_ORIGIN` | web 代理與 SSR loader 呼叫 API 的位址 |
| `TRUST_TUNNEL_PROXY` | 選用，預設 `false`。web 前面接 ngrok、Cloudflare Tunnel 這類在本機執行的通道時設 `true`，見 §7 |
| `DATABASE_URL` | 開發資料庫（Compose `postgres`，`127.0.0.1:55432`） |
| `TEST_DATABASE_URL` | 整合測試資料庫（Compose `postgres-test`，`127.0.0.1:55433`），必須與 `DATABASE_URL` 不同 |
| `SESSION_SECRET` | Session Cookie 簽章金鑰，至少 32 字元。**請換成隨機值**（產生方式見下方） |
| `SESSION_COOKIE_SECURE` | Cookie 是否加 `Secure`。本機 HTTP 必須是 `false`；日後改 HTTPS 時設 `true`（正式環境的 `https` 網址必須搭配 `true`） |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_SECURE`、`SMTP_USER`、`SMTP_PASSWORD` | 寄信設定，本機指向 Mailpit；帳密必須同時設定或同時留空 |
| `MAIL_FROM` | 寄件者，例如 `南天宮網站 <no-reply@nantiangong.local>` |
| `MEDIA_ROOT`、`BACKUP_ROOT` | 媒體與備份目錄（預設 `storage/media`、`storage/backups`，Git 不追蹤） |
| `MEDIA_MAX_UPLOAD_BYTES`、`MEDIA_MAX_PIXELS`、`MEDIA_PROCESS_CONCURRENCY` | 上傳上限（預設 75 MiB）、像素上限、Sharp 同時處理數 |
| `SWAGGER_ENABLED` | 是否提供 Swagger UI（`/api/docs`）；未設定時為關閉，範例檔為開發方便設成 `true` |
| `RATE_LIMIT_LOGIN_*`、`RATE_LIMIT_PUBLIC_*` | 登入與公開表單（預約、忘記密碼、接受邀請、重設密碼）的限流次數與時間窗（秒） |
| `TEST_DATABASE_NAME` | 選用：整合測試改用同一伺服器上的另一個資料庫，名稱必須含 `test` |
| `WEB_BUILD_DIR` | 選用：web 的 build 輸出目錄（相對 `apps/web`，預設 `build`），build 與 `npm start` 要用同一個值，見 §7 |

產生 `SESSION_SECRET`：

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

設定在 API 啟動時一次驗證，任何錯誤會全部列出後結束。前端只拿到公開設定；資料庫、Session、SMTP 等伺服器設定不使用 `VITE_` 前綴，也不會進入瀏覽器端程式。

## 4. 基礎設施（Docker Compose）

| 服務 | 主機位址 | 說明 |
| --- | --- | --- |
| PostgreSQL（開發） | `127.0.0.1:55432` | 資料庫 `nantiangong`，volume `pgdata` |
| PostgreSQL（測試） | `127.0.0.1:55433` | 資料庫 `nantiangong_test`，volume `pgdata-test`，`test` profile |
| Mailpit SMTP | `127.0.0.1:1025` | 接收所有寄出的信，不會真的寄出 |
| Mailpit 網頁 | <http://localhost:8025> | 查看邀請、重設密碼信 |

主機的 5432 常被其他 PostgreSQL 使用，因此改用 55432／55433。所有 port 只綁 `127.0.0.1`。

**先開啟 Docker Desktop，等它顯示正在執行（`docker version` 可以看到 Server 版本）後，才執行下面的 `infra:*` 指令**；Docker 沒有啟動時，這些指令會直接失敗。

```bash
npm run infra:up         # 啟動開發 PostgreSQL 與 Mailpit（等到健康檢查通過）
npm run infra:test:up    # 啟動測試 PostgreSQL 與 Mailpit
npm run infra:down       # 停止並移除容器；資料 volume 保留
```

## 5. 初始化

先確認 Docker Desktop 已在執行（見 §4），再依序執行：

```bash
npm run infra:up
npm run db:migrate         # 套用 apps/api/prisma/migrations
npm run db:seed            # 可重複執行的初始資料：已知宮名、聯絡方式、服務等；不會覆寫後台已編輯的內容
npm run admin:bootstrap    # 建立第一位管理員
```

- 系統**沒有預設帳號或密碼**，seed 也不建立帳號。第一位管理員只能用 `admin:bootstrap` 建立；已有啟用中的管理員時會拒絕。
- **正式 seed 之後，官網還不能預約**：6 項服務已發布，但預約預設關閉，也還沒有任何時段。要由管理員到後台「服務預約設定」開啟各服務的預約，再到「時段設定」建立時段，民眾才能在 `/appointment` 選到服務與時間。本機想先看看效果，可以改跑下方的 `db:seed:demo`。
- **一次預約好幾個小時（連續預約多個時段）**：每項服務預設一筆預約只占一個時段。要讓民眾一次約多個相接的時段（例如每個時段一小時，約 10:00–13:00 就是 3 個時段），到「服務預約設定」打開該服務的「可連續預約多個時段」，和「開放線上預約」、特殊日期設定一起按「儲存預約設定」（會留下操作紀錄）。目前規劃只開給「命盤論事」。時段的建法：先在「時段設定」建立某一天每個一小時的時段，再到各時段的詳細頁用「複製到其他日期」複製到其他日期（可一次加入多個日期，或連續幾週）。民眾選好日期與開始的時段後，再選「要預約多久？」；涵蓋的每個時段各占一個名額。之後關閉這個設定只影響新的申請，已約好的預約照舊保留。
- 互動模式依序詢問 Email、顯示名稱、密碼（輸入不顯示，需輸入兩次）。必須在互動終端機執行；在非互動環境（腳本、CI、部分 IDE 的輸出面板）會直接拒絕，這時請改用 `--password-stdin`。
- 自動化時用 `--password-stdin`，密碼從標準輸入的第一行讀取，不出現在指令參數中（不接受 `--password`）：

  ```bash
  # Git Bash
  npm run admin:bootstrap -- --email admin@example.com --display-name 管理員 --password-stdin < password.txt
  ```

  PowerShell 5.1 以管線傳給外部程式時會改變非 ASCII 字元的編碼；密碼含中文等字元時請用互動模式。
- 之後的帳號由管理員在後台「管理員帳號」邀請（新帳號一律是管理員），邀請信可在 Mailpit 查看。
- `npm run db:seed:demo` 另外建立**清楚標示的本機展示資料**：會先補跑正式 seed，再建立標示「示範」的法會活動與未來的示範時段，並開啟 6 項初始服務的預約（不會建立預約紀錄）。可重複執行；`NODE_ENV=production` 時會拒絕執行。它不屬於正式初始化，正式資料請勿執行。

### 匯入照片素材

```bash
npm run media:import -- --manifest assets/photo-index.csv
```

依 `assets/photo-index.csv` 的相對路徑與 SHA-256 逐檔校驗 `assets/source/photos/` 的 61 張原檔，匯入到 `MEDIA_ROOT` 並以 Sharp 產生 WebP 衍生圖，最後列出成功、重複與失敗的檔案。可重複執行；相同內容的檔案不會重複建立。原始素材保持不動（只讀取，不改名也不改內容）。照片的人物與神明身分不會自動判斷，匯入後由後台人工分類。

- 61 張約需 1.5 到 2.5 分鐘（依電腦而定）；第二次執行時全部判為「重複」，幾秒內完成。
- manifest 的 `relative_path` 以專案根目錄為基準，而且必須位於 `assets/source/` 內。
- 只要有任一筆失敗（找不到檔案、大小或 SHA-256 不符、不是圖片、圖片損壞等），會以「第 N 行 檔名：原因」列出，指令以非 0 結束。其他檔案照常匯入；修正後重新執行即可，已匯入的會判為重複。
- 每次執行都會寫入維護紀錄，可在後台「維護與備份」查看。

### 角色與日常操作

後台只有一種身分「管理員」（程式與資料庫的內部值是 `SUPERVISOR`）。能登入後台的人都可以直接修改與發布，不需要送審。權限仍由 API 檢查。

- **管理員可以**：處理預約（確認、改期、取消、完成）與匯出預約 CSV；設定時段與「服務預約設定」；編輯與預覽內容，發布、下架、封存、解除封存、還原版本與調整發布排序，以及永久刪除從未發布過的內容；上傳與整理媒體，回收、還原與永久刪除媒體；「管理員帳號」（邀請、停用、重寄邀請、強制登出）；查看所有操作紀錄與「維護與備份」頁；在「個人設定」改自己的密碼。
- **發布變更**：後台「發布變更」頁（`/admin/publish`）集中列出已修改但還沒發布的內容，在同一頁確認後發布，不必逐一進到每項內容裡操作。原本的送審與「待審內容」頁已移除；過去的送審紀錄仍會顯示在操作紀錄中。
- 新邀請的帳號一律是管理員，邀請時不用選角色。
- 舊資料裡可能還有「一般管理員」（`ADMIN`，可以編輯但不能發布）帳號：「管理員帳號」列表會標示「一般管理員（不能發布）」，按「改為管理員」即可升級。這類帳號開管理員專用的頁面會看到無權限的畫面，呼叫 API 會回 403。
- 系統至少要保留一位啟用中的管理員，最後一位管理員不能被停用或降級。

## 6. 開發模式

```bash
npm run dev
```

同時啟動 API（`node --watch`）與 web（Vite），Ctrl+C 會一起結束。

| 入口 | 網址 |
| --- | --- |
| 官網 | <http://localhost:5173> |
| 後台 | <http://localhost:5173/admin>（登入頁 `/admin/login`） |
| API 健康檢查 | <http://localhost:5173/api/v1/health/ready> |
| Swagger（`SWAGGER_ENABLED=true` 時） | <http://localhost:5173/api/docs> |
| Mailpit | <http://localhost:8025> |

請用與 `APP_ORIGIN` 完全相同的主機名稱開啟網站（預設 `localhost`，不是 `127.0.0.1`）。後台的變更請求會檢查 Origin，主機名稱不同會被拒絕（「請求來源不符」）。

也可分開啟動：`npm run dev:api`、`npm run dev:web`。

## 7. 正式模式（本機）

```bash
npm run build    # 依序建置 contracts → API（apps/api/dist）→ web SSR（apps/web/build）
npm start        # 同時啟動 API（apps/api/scripts/start.mjs）與 web（node server.ts）
```

- API 與 web 的正式入口都一律以 production 模式執行，不管根 `.env` 或環境變數的 `NODE_ENV` 是什麼；其他設定仍讀根目錄 `.env`。
- `WEB_BUILD_DIR`（選用，預設 `build`）：web 的 build 輸出目錄，以 `apps/web` 為基準，而且必須位於 `apps/web` 之內（例如 `build-staging`），否則找不到 `node_modules`。只有需要同時保留多份 web build 時才設定，而且 build 與 start 必須使用相同的值。根目錄的 `npm run build` 會寫到預設目錄；要寫到別的目錄時，請分開執行：

  ```bash
  npm run build -w @nantiangong/contracts
  npm run build -w @nantiangong/api
  WEB_BUILD_DIR=build-staging npm run build -w @nantiangong/web
  WEB_BUILD_DIR=build-staging npm start
  ```
- 因此 `npm start` 前必須把 `SESSION_SECRET` 換成隨機值：production 模式會拒絕 `.env.example` 的範例值，API 不會啟動。不需要 Swagger 時設 `SWAGGER_ENABLED=false`。
- web 的 `server.ts` 提供 `build/client` 靜態檔、`/api` 與 `/media` 代理，其餘請求交給 React Router SSR。內容發布後下一次請求就會讀到新版本，不需要重新 build。
- web 伺服器是瀏覽器連線的第一站：轉給 API 的 `X-Forwarded-For／Proto／Host／Port` 一律以實際連線覆寫，不採用瀏覽器自帶的值（避免偽造來源 IP 繞過限流）。
- 用 ngrok 這類在本機執行的通道分享時，設 `TRUST_TUNNEL_PROXY=true`：只對本機（loopback）連線採用通道送來的 `X-Forwarded-For` 最後一筆與 `X-Forwarded-Proto`。沒設的話，經過通道的連線一律被當成本機 http，登入 Cookie（Secure）會被瀏覽器拒收，所有訪客也會共用同一份限流額度。

  ```powershell
  # 終端機 1：開通道，記下畫面上的 https 網址
  ngrok http 5173
  # 終端機 2：以該網址啟動正式模式（環境變數優先於 .env，不必改 .env）
  $env:APP_ORIGIN='https://你的網址.ngrok-free.app'; $env:SESSION_COOKIE_SECURE='true'; $env:TRUST_TUNNEL_PROXY='true'; $env:SWAGGER_ENABLED='false'; npm start
  ```

  通道開著時，任何人拿到網址都能連進這台電腦上的網站；不用時請關閉。

## 8. 檢查與測試

| 指令 | 內容 |
| --- | --- |
| `npm run lint` | ESLint（全部 workspace） |
| `npm run typecheck` | contracts、API（含 Prisma generate）、web（含 React Router typegen）與 E2E 的 TypeScript 檢查 |
| `npm run contracts:check` | 重新產生 OpenAPI 與型別並比較，有漂移就失敗 |
| `npm test` | 單元測試：API（Vitest＋SWC，不連資料庫）與 web（Vitest） |
| `npm run test:integration` | 自動啟動測試 PostgreSQL，以真實資料庫跑 API／交易／權限整合測試 |
| `npm run test:e2e` | Playwright 瀏覽器流程測試，含 axe 無障礙掃描（見下方） |
| `npm run test:e2e:webkit` | 同一套 E2E 改用 WebKit（Safari 引擎）跑桌面與 iPhone 尺寸；第一次需要 `npx playwright install webkit`。CI 不會跑，改動版面或觸控操作後手動執行 |
| `npm run test:coverage` | 覆蓋率報告：API 的單元＋整合測試合併計算、web 的單元＋元件測試；報告在 `apps/api/coverage/`、`apps/web/coverage/` 的 `index.html`。需要測試 PostgreSQL，約 6 分鐘 |
| `npm run test:load` | 壓力測試：在獨立環境（DB `nantiangong_load`、port 3400／5400）模擬多人同時瀏覽、查時段、搶名額，並驗證頻率限制。需要現有的 build，約 4 分鐘；說明見 `tests/load/options.ts` |
| `npm run check` | typecheck＋lint＋contracts:check＋單元測試 |

- web 的元件測試（`*.test.tsx`）在檔案開頭以 `// @vitest-environment happy-dom` 切換成模擬瀏覽器環境，共用的 render 輔助在 `apps/web/src/test-support/`。
- E2E 的 `tests/e2e/specs/a11y.spec.ts` 以 axe 掃描官網與後台主要畫面（WCAG 2.2 AA）。critical／serious 的違規會讓測試失敗；已知但暫不修的項目列在該檔的 `KNOWN_ISSUES`。

### 整合測試的資料隔離

- 只使用 `TEST_DATABASE_URL` 指向的資料庫（可用 `TEST_DATABASE_NAME` 改名，例如 `TEST_DATABASE_NAME=nantiangong_test_booking`）。資料庫不存在時會自動建立並套用 migrations。
- 測試入口會拒絕執行：名稱不含 `test`、或與開發 `DATABASE_URL` 指向同一個 port＋資料庫。清空資料前會再確認目前連線的資料庫名稱含 `test`。
- 測試的媒體與備份目錄在 `storage-test/<資料庫名稱>/`，每次執行前清空，不會碰到 `storage/`。

### E2E

```bash
npx playwright install chromium   # 第一次需要下載瀏覽器
npm run build
npm run test:e2e
```

- E2E 測的是正式 build 後的系統：自動啟動 API（port 3300）與 web（port 5300），使用測試 PostgreSQL 上的獨立資料庫 `nantiangong_e2e`（每次重建）、`storage-test/e2e/` 與 Mailpit。設 `E2E_BUILD=1` 可在測試前自動 build。
- port、資料庫名稱等可用 `E2E_API_PORT`、`E2E_WEB_PORT`、`E2E_DB_NAME` 等變數覆寫，說明見 `tests/e2e/playwright.config.ts` 與 `tests/e2e/support/env.ts`。
- 報告在 `playwright-report/`，失敗時的 trace 與截圖在 `test-results/e2e/`。
- E2E 一律使用預設的 `apps/web/build`，執行時不要設定 `WEB_BUILD_DIR`。

## 9. 備份與還原

```bash
npm run backup -- --output storage/backups/NAME
npm run restore -- --input storage/backups/NAME
```

上面的範例路徑以預設的 `BACKUP_ROOT=storage/backups` 為準。`NAME` 換成自己取的名稱，例如 `2026-12-09`。

- 備份資料夾包含資料庫的 `pg_dump`、媒體原檔與衍生圖、記錄相對路徑與 SHA-256 的 manifest，以及 schema／程式版本與建立時間。不包含 Session、SMTP 帳密等機密。
- `pg_dump`／`pg_restore` 透過 Compose 的 PostgreSQL 容器執行，因此 Docker 必須在執行中。資料庫必須是本機 Compose 的 PostgreSQL（`127.0.0.1:55432` 或 `55433`）。
- `--output` 與 `--input` 都必須是 **`BACKUP_ROOT` 底下的一層資料夾**（相對路徑以執行指令時的目錄為基準）。名稱只能用英數、點、底線與連字號，而且要以英數開頭。改過 `BACKUP_ROOT` 時，路徑要跟著改，否則會被拒絕。
- 備份：`--output` 可以省略，省略時自動命名為 `backup-YYYYMMDD-HHmmss`（台北時間）。資料夾已存在時會拒絕，不會覆寫。備份期間不能永久刪除媒體（後台會顯示「備份或還原作業進行中」）。備份失敗或中斷時不會留下可用的備份：失敗的資料夾會清掉；程序被中斷時，資料夾會留下 `INCOMPLETE` 標記，後台顯示「作業已中斷」，不會列為可用備份，還原也會拒絕。
- 還原的目標是目前設定（`DATABASE_URL`、`MEDIA_ROOT`）指向的環境。目標資料庫必須已經執行過 `npm run db:migrate`。建議先停止 API 再還原。
- 還原前會先驗證 manifest、每個檔案的 SHA-256、版本相容性，並確認目標是本機環境。任何一項不符都會在覆寫前停止，不做任何變更。通過後會列出目標資料庫與媒體目錄，**要求輸入目標資料庫名稱確認**。非互動環境（腳本、CI）請加上 `--confirm-target <目標資料庫名稱>`，名稱不符一樣會拒絕：

  ```bash
  npm run restore -- --input storage/backups/NAME --confirm-target nantiangong
  ```

- 覆寫前會自動把目標現況備份到 `BACKUP_ROOT/pre-restore-YYYYMMDD-HHmmss`。還原後會登出所有既有登入，並撤銷尚未使用的邀請與重設連結；帳號要用原本的密碼重新登入。
- 資料庫的匯入在同一個交易內完成。匯入途中出錯，或執行還原的程式被中途結束（關閉視窗、Ctrl+C、當機），資料庫都會維持原狀。後台的維護紀錄會顯示「已中斷」，並列出還原前備份；確認原因後，重新執行同一個還原指令即可。
- 資料庫覆寫完成後，如果之後的步驟才失敗（筆數核對、切換媒體目錄、補套用 migrations、關聯檢查），**不會自動退回**。
  - 錯誤訊息以「資料庫已被覆寫為備份 … 的內容」開頭，說明媒體目錄目前的狀態，最後附上回到還原前狀態的指令，例如 `npm run restore -- --input storage/backups/pre-restore-YYYYMMDD-HHmmss`。
  - 請先停止 API，再到專案根目錄執行這個指令。
  - 後台維護紀錄的「資料庫已還原」會顯示「是」。
- 切換媒體目錄失敗、又無法移回時，原本的媒體檔會留在 `MEDIA_ROOT/.pre-restore-<紀錄 ID>`，不會被刪除。請依錯誤訊息手動移回。
- 還原程式被強制結束後，PostgreSQL 容器裡可能留下停住的 `pg_restore`。它不影響資料，但**不要直接結束那個程序**，結束後該容器的 `docker exec` 可能從此卡住。請按以下步驟處理：
  1. 停止 API。
  2. 執行 `docker compose restart postgres` 重新啟動資料庫容器。
  3. 如果 `docker compose ps` 仍顯示 unhealthy，改用 `docker compose up -d --force-recreate postgres` 重建容器。資料存在 volume 裡，不會因此消失。
- **備份含預約個資，最多保留 90 天**（官網隱私權告知第四項）。API 啟動時、之後每 24 小時，以及每次 `npm run backup` 完成後，會刪除超過 90 天、由系統自動命名的 `backup-…` 與 `pre-restore-…`。用 `--output` 自行命名的備份不會自動刪除，只會在紀錄或畫面上提醒，請確認後手動刪除。
- **還原後要重新刪除個資**：還原會帶回備份之後才由管理員提前刪除的個資，請對照後再刪除一次。滿三年的預約會在 API 啟動時自動清除。
- 每次備份、還原與素材匯入的結果都會記錄在維護紀錄，管理員可在後台「維護與備份」查看。備份還原只能從本機指令執行，網頁上沒有對應的操作。

## 10. 專案結構與產生流程

```text
nantiangong/
├─ apps/
│  ├─ web/
│  │  ├─ src/
│  │  │  ├─ root.tsx、routes.ts    # SSR 外殼與路由表
│  │  │  ├─ pages/                 # 公開頁 route modules；admin/ 為後台
│  │  │  ├─ components/            # home、appointment、admin、layout、ui
│  │  │  ├─ hooks/                 # admin/<領域>/ 內為後台 Query hooks
│  │  │  ├─ lib/                   # API client、Query 設定、日期、SEO、內容 renderer
│  │  │  └─ data/                  # 固定 UI 常數（營運內容已移到資料庫）
│  │  ├─ public/
│  │  ├─ server.ts                 # 正式模式入口（SSR＋同源代理）
│  │  └─ server-support.ts         # 正式與開發模式共用的 .env 載入與代理
│  └─ api/
│     ├─ src/
│     │  ├─ main.ts、app.setup.ts  # 啟動與共用 HTTP 設定（前綴、Session、錯誤格式）
│     │  ├─ config/                # 環境設定驗證
│     │  ├─ database/              # Prisma、pg Pool、交易與鎖定工具
│     │  ├─ common/                # 錯誤、驗證、權限 decorator、分頁、台北時間
│     │  ├─ modules/               # auth、admin-users、booking-services、slots、appointments、
│     │  │                         # content、media、mail、audit、ops、dashboard、health
│     │  ├─ cli/                   # admin:bootstrap、media:import、backup、restore
│     │  └─ generated/prisma/      # Prisma Client 產生碼（Git 不追蹤）
│     ├─ prisma/
│     │  ├─ schema/*.prisma        # 依領域拆檔的資料模型
│     │  ├─ migrations/            # 含 Prisma 無法表達的 CHECK／EXCLUDE／partial index SQL
│     │  └─ seed.ts、seed-demo.ts
│     └─ test/                     # 真實資料庫整合測試
├─ packages/contracts/
│  ├─ openapi.json                 # 產生碼，納入版控
│  └─ src/generated/api.d.ts       # 產生碼，納入版控
├─ tests/e2e/                      # Playwright
├─ assets/photo-index.csv          # 61 張素材的來源與 SHA-256
├─ assets/source/photos/           # 素材原檔（Git 不追蹤）
├─ storage/                        # 媒體與備份（runtime，Git 不追蹤）
├─ storage-test/                   # 測試用儲存（Git 不追蹤）
├─ docs/
└─ compose.yaml
```

### Prisma

- 修改 `apps/api/prisma/schema/*.prisma` 後執行 `npm run db:migrate:dev` 產生新的 migration。Prisma 不管理 CHECK、EXCLUDE 與 partial unique index，相關欄位變更時要在新 migration 內手動調整 SQL。
- `npm run db:generate` 產生 Prisma Client 到 `apps/api/src/generated/prisma/`。API 的 dev、build、test、typecheck 與各 CLI 指令執行前都會自動產生，一般不必手動執行。
- `npm run db:migrate` 只套用既有 migrations，不會產生新的 migration，也不會重設資料。
- **升級守則**：`pg`、`prisma`、`@prisma/client`、`@prisma/adapter-pg` 要當成一組一起升級，不可以只升 `pg`。原因：
  - Prisma 在交易內讀取多個關聯時，會在同一條連線同時送出多條查詢。pg 8 會自動排隊，只印出「client.query() when the client is already executing a query」警告，結果正確。pg 9 預計不再支援這種用法。
  - `@prisma/adapter-pg` 自己相依 pg 8。單獨升 pg 會裝出兩份 pg，adapter 可能認不得我們傳入的連線池。

  升 pg 9 前，先確認 Prisma 的 release notes 寫明支援，再用 `NODE_OPTIONS=--throw-deprecation npm run test:integration` 跑完整整合測試。

### contracts（API 型別）

```text
Nest DTO／decorator → OpenAPI JSON → openapi-typescript → packages/contracts → 前端 openapi-fetch
```

- `npm run contracts:generate`：由 API 匯出 `packages/contracts/openapi.json`，再產生 `src/generated/api.d.ts`。匯出只建立 Nest 模組圖，不連資料庫、不寄信；沒有 `.env` 時改用 `.env.example` 的範例值。
- 修改 API 的端點或 DTO 後要重新產生並一起提交；`npm run contracts:check` 會在規格或型別漂移時失敗。產生碼不手改。

## 11. 分支與 GitHub Actions

專案使用兩條分支。GitHub 預設分支 `main` 保留舊版 GitHub Pages 網站。所有新功能及修正直接在 `develop` 開發。首次下載後先執行 `git switch develop`。

`develop` 的 `.github/workflows/ci.yml` 包含三項平行測試。

| job | 內容 |
| --- | --- |
| checks | `npm ci` → typecheck → lint → contracts:check → API 單元測試 → web 單元與元件測試（含覆蓋率門檻） |
| integration | 以 `npm run infra:test:up` 啟動測試 PostgreSQL 與 Mailpit，API 單元＋整合測試合併跑，並檢查覆蓋率門檻 |
| e2e | 建置後用 Chromium 測試 Cloudflare 私人站和全端網站（含無障礙掃描）。失敗時上傳 `playwright-report/` 與 `test-results/` |

這三項測試不需要部署金鑰。推送到 `develop` 且全部通過後，`deploy-preview` 才會使用 GitHub 的 `cloudflare-preview` 環境更新[私人預覽站](docs/cloudflare-preview.md)。Pull Request 和手動觸發這個流程只跑測試。

覆蓋率門檻設在 `apps/api/vitest.coverage.config.mts` 與 `apps/web/vitest.config.ts`，略低於目前的實際數字。新程式沒有測試、拉低整體比例時，CI 會失敗，並把覆蓋率報告上傳成 artifact。本機可用 `npm run test:coverage` 先確認。

目前 `main` 仍有舊版 `deploy.yml`，推送到該分支可能更新公開的 GitHub Pages。私人站的部署流程不會變更正式網域。

## 12. Windows 注意事項

- 指令都是跨平台的 npm scripts，PowerShell 與 Git Bash 皆可執行；本文件的 shell 範例以 Git Bash 為主。
- Docker Desktop 必須先啟動並顯示正在執行，才能執行 `infra:*`；整合測試、E2E 與備份還原也都需要它。重新開機後，要先開 Docker Desktop，再執行一次 `npm run infra:up`（需要時再加 `infra:test:up`）；資料 volume 會保留。
- 從小寫磁碟代號（`c:\…`）的路徑啟動時，Vitest 可能因路徑大小寫不同而載入兩份，所有測試檔都以「Cannot read properties of undefined (reading 'config')」失敗。API 的測試指令已改用實際路徑啟動；web 若遇到這個情況，請在 PowerShell 以大寫磁碟代號的路徑（`C:\…`）重新執行。
- Git for Windows 預設 `core.autocrlf=true`，取出的檔案會是 CRLF；`contracts:check` 比較前會統一換行，不會因此誤判漂移。
- `assets/photo-index.csv` 的來源欄位含中文 ZIP 名稱，請保持 UTF-8。素材已整理在 `assets/source/photos/`，請不要改名或重新存檔，否則 SHA-256 校驗會失敗。原始 ZIP 與 MOV 已不在 repo 中；`.gitignore` 仍排除根目錄的 ZIP、MOV 與 `assets/source/`。
- 在 PowerShell 5.1 讀寫中文檔案時請明確指定 `-Encoding utf8`。
- 專案若放在 OneDrive 等同步資料夾，`node_modules`、`storage/`、`storage-test/` 的大量檔案也會被同步，可能拖慢安裝與測試或造成檔案被鎖定。
