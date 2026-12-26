# 南天宮網站驗收紀錄

本文件記錄驗收的實際執行結果。最後更新：2026-12-09 21:05（台北時間）。**驗收已結束，本版是最終彙整。** 驗收在 01:10 依使用者要求暫停，19:20 左右繼續；所有 agent 停手後，main 在 20:25–21:01 跑了最後一輪（〔MAIN-FINAL〕、〔E2E〕）。

- 結果欄只能填：未執行、通過、失敗、部分通過（寫明缺口）、不適用（寫明理由）。
- 只有實際執行並附上證據後才能改成「通過」。跳過、只通過編譯或只有計畫的項目都維持「未執行」。
- 證據寫指令輸出摘要、報告或 log 路徑、截圖、執行時間。證據代號見 §2.1。
- 一個 ID 有多種驗證方式時，全部都有通過的證據才寫「通過」；只有部分有證據就寫「部分通過」並寫明缺口。
- 驗收 ID 與摘要出自 [admin-spec.md](admin-spec.md)，必跑項目出自 [claude-handoff.md](claude-handoff.md) §6 與 [implementation-plan.md](implementation-plan.md) §13.2、§15。

## 1. 驗收環境

以下實際值於 2026-12-09 00:57 查詢。

| 項目 | 規格 | 實際值 | 取得方式 |
| --- | --- | --- | --- |
| 作業系統 | — | Windows 11 Home 10.0.26300（x64）；指令在 Git Bash（MSYS2）與 Windows PowerShell 5.1 執行 | `cmd /c ver`、`uname -a` |
| Node.js | 規格為 24；經使用者同意改用 22.20（engines：`^22.18.0 \|\| >=24.0.0`） | v22.20.0 | `node -v` |
| npm | 隨 Node 附帶 | 10.9.3 | `npm -v` |
| Docker／Compose | — | Docker Engine 29.3.1（client 與 server）；Docker Compose v5.1.1 | `docker version`、`docker compose version` |
| PostgreSQL | 17（`postgres:17-alpine`） | 17.12。開發用 `postgres` 服務在 `127.0.0.1:55432`；測試用 `postgres-test` 服務（Compose profile `test`）在 `127.0.0.1:55433`。兩者都是 Up (healthy)。本機 5432 已被其他 PostgreSQL 使用，所以改用 55432／55433 | `docker compose exec -T postgres postgres --version`、`docker compose --profile test exec -T postgres-test postgres --version`、`docker compose --profile test ps` |
| Mailpit | v1.29（`axllent/mailpit:v1.29`） | v1.29.7。SMTP 在 `127.0.0.1:1025`，網頁與 API 在 `127.0.0.1:8025`，Up (healthy) | `curl -s http://127.0.0.1:8025/api/v1/info` |
| Playwright／Chromium | @playwright/test 1.65.2 | 1.65.2；Chromium 159.0.8154.6（Playwright 瀏覽器 `chromium-1255`） | `npx playwright --version`、`chrome.exe` 的檔案版本 |
| 受驗版本 | — | HEAD 是 `b372bf8`（Initial commit），本次所有實作都還沒 commit（未經使用者同意不 commit）。因此證據對應的是 2026-12-09 當時的工作樹，不是某一個 commit | `git rev-parse HEAD`、`git status` |

素材：

- 驗收用的 61 張照片放在 `assets/source/photos/`（61 個 .jpg），以 `assets/photo-index.csv`（61 列）匯入。
- 專案根目錄原本有 5 個「1 神明形象照-*.zip」與 `F4X50122-001.MOV`。這些檔案由使用者於 2026-12-08 自行移除，使用者已確認不需要還原。這不是 agent 造成的，所有 agent 都沒有刪除或搬動素材。

## 2. 指令與實測結果

| # | 指令 | 驗證內容 | 結果 | 證據／備註 |
| --- | --- | --- | --- | --- |
| 1 | `npm ci` | 依 lockfile 安裝 | 未執行 | 驗收期間依規則 agent 不得執行 npm install／ci，最後一輪〔MAIN-FINAL〕也沒有執行。lockfile 由 npm 11 產生（§8.1）。交付後需由使用者在乾淨的 clone 上執行一次 |
| 2 | `npm run infra:up`、`npm run infra:test:up` | 開發與測試 PostgreSQL、Mailpit 啟動並通過健康檢查 | 通過 | 〔QA-OPS〕`npm run infra:up`、`npm run infra:test:up` 都是 exit 0，postgres、postgres-test、mailpit 都是 Healthy（`<scratchpad>/qaops/logs/infra-up.log`、`infra-test-up.log`）。〔E2E〕開頭的 `infra:test:up` 也是 Healthy |
| 3 | 全新初始化：空 volume → `npm run db:migrate` → `npm run db:seed` → 再跑一次 `npm run db:seed` | migrations 套用成功；seed 可重入、不產生重複資料 | 部分通過 | 〔QA-OPS〕在空資料庫 `nantiangong_manual_qaops`（55433）照 README 執行：`db:migrate` 套用 6 個 migration；`db:seed` 第一次新建 24 筆內容與 6 個預約服務，第二次全部略過，各表筆數相同（content 24、revisions 24、services 6、admin 0）（`logs/migrate.log`、`seed1.log`、`seed2.log`、`counts-after-seed*.txt`）。spec-plan 19:32 在另一個空庫得到相同結果，`prisma migrate diff` 也回報 No difference（`<scratchpad>/qa/spec-plan/seed-run1.txt`、`seed-run2.txt`）。〔E2E〕每次也在重建的空庫上 migrate、seed。〔MAIN-FINAL〕`npm run db:drift` 回報 No difference detected、exit 0（`db-drift.log`）。缺口：用的是空資料庫，不是空 volume，Compose 第一次建立 volume 時的建庫步驟沒有實測；原因是測試 PostgreSQL 由多個 agent 共用，不能清掉 volume |
| 4 | `npm run admin:bootstrap` | 互動建立首位主管、密碼輸入隱藏、沒有預設帳密（A01） | 通過 | 〔QA-OPS〕互動模式用 Windows ConPTY 模擬終端機執行，輸出「已建立主管帳號」，紀錄裡找不到密碼字串（不回顯）。`--password-stdin` 照 README 的 Git Bash 範例執行成功。已有主管時再執行被拒（exit 1），`--password` 參數也被拒（exit 1）。seed 兩次後 admin_users 都是 0（`logs/bootstrap-*.log`）。整合測試 `a01-bootstrap-invite.int-spec.ts` 也通過。建議使用者在真正的 Windows Terminal 手動輸入一次，確認密碼不回顯（§5.1） |
| 5 | `npm run media:import -- --manifest assets/photo-index.csv`（連跑兩次） | 61 張素材校驗與匯入；第二次不重複；錯誤明確回報（M01） | 通過 | 〔QA-OPS〕第一次新匯入 61、重複 0、失敗 0（92 秒）；第二次重複 61（2.2 秒），DB 仍是 61 筆 READY、244 個衍生圖。壞 manifest 共 8 列，涵蓋缺檔、SHA 不符、大小不符、不是圖片、截斷 JPEG、路徑跳出 assets/source、欄位格式錯誤，每列都以「第 N 行 檔名：原因」列出，exit 1，維護紀錄為 FAILED，沒有新增資產。61 張原檔的 sha256、大小、mtime 在匯入前後都相同（`logs/media-import-*.log`、`photos-sha-*.txt`）。〔IMPORT〕在另一個獨立 DB 連跑兩次，結果相同 |
| 6 | `npm run lint` | ESLint 全 workspace（含 tests/e2e） | 通過 | 〔MAIN-FINAL〕20:25:54 開始，exit 0（12 秒，`lint.log`）。main 在 20:34、20:38 又改了 E2E helper 與 `WorkflowActions.tsx`，〔DV-RECHECK〕在這之後重跑，exit 0。之前〔CI-4〕、〔LINT〕、qa-ops 也都是 exit 0。01:00–01:02 曾兩次失敗（qa-ci exit 1、spec-plan exit 2），原因都是掃到各 agent 的 `apps/web/build-*` 產物；01:03 在 `eslint.config.js` 的 `globalIgnores` 加入 `'**/build-*'` 後修正 |
| 7 | `npm run typecheck` | contracts、api、web 型別與 route typegen，最後一步是 `tsc -p tests/e2e/tsconfig.json --noEmit` | 通過 | 〔MAIN-FINAL〕exit 0（18 秒，`typecheck.log`，最後一步就是 `tsc -p tests/e2e/tsconfig.json --noEmit`）。〔DV-RECHECK〕在 20:34、20:38 的修改之後重跑，exit 0。之前〔CI-4〕、qa-ops 也都是 exit 0 |
| 8 | `npx tsc -p tests/e2e/tsconfig.json --noEmit` | E2E 測試碼型別檢查 | 通過 | 根目錄 `npm run typecheck` 已包含這一步（#7 的最後一步），隨〔MAIN-FINAL〕與〔DV-RECHECK〕通過。qa-ops 也單獨執行過，exit 0（`checks/tsc-e2e.log`） |
| 9 | `npm run contracts:check` | API 型別沒有漂移 | 通過 | 〔MAIN-FINAL〕輸出「contracts 與 API 規格一致」、exit 0（6 秒，`contracts-check.log`）。之前〔CI-4〕、qa-ops、qa-api 的結果相同 |
| 10 | `npm test` | api、web 單元測試 | 通過 | 〔MAIN-FINAL〕根目錄 `npm test` exit 0：api 27 檔 199 項、web 29 檔 261 項全部通過（`test.log`）。main 改 `WorkflowActions.tsx` 後重跑 web 單元測試，29 檔 261 項全部通過（`test-web-after-fix.log`，20:38:24）。之前〔CI-4〕、qa-ops 也通過；qa-ops 19:30 那次有 1 項失敗，因為該測試檔當時正被其他 agent 修改 |
| 11 | `npm run test:integration` | 真實 PostgreSQL 的 API／交易／鎖定測試 | 通過 | 〔INT-全套〕所有 agent 停手後，main 執行根目錄 `npm run test:integration`：38 檔、231 項全部通過，exit 0，219 秒（`test-integration.log`）。`apps/api/test/` 下的 `*.int-spec.ts` 正好 38 檔，§5 引用的整合測試都包含在內。之前 qa-api 19:50 的完整執行是 38 檔 229 項全部通過；qa-ops 19:31、19:44 兩次各有 3 項、2 項失敗，當時測試檔和程式正被其他 agent 修改，不算完整結果 |
| 12 | `npm run build` | 依序建置 contracts、API、web SSR | 通過 | 〔MAIN-FINAL〕根目錄 `npm run build`（依序 contracts、api、web）exit 0，15 秒，20:30:46 完成（`build.log`）。main 改 `WorkflowActions.tsx` 後重新建置 web，exit 0（`build-web-after-fix.log`），之後才跑最後一次 E2E。之前〔CI-4〕、qa-ops 的分開建置也都是 exit 0 |
| 13 | `npm start` | 正式模式啟動；直接開官網詳細頁與後台深層頁、重新整理、返回（U04） | 通過 | 〔MAIN-FINAL〕在開發 DB 上執行根目錄 `npm start`：API（`http://127.0.0.1:3000/api/v1`）與 web（`http://localhost:5173`，啟動訊息為「正式模式」）都就緒（`npm-start.log`）。21:01:10 在同一個 `npm start` 下擷取回應標頭（`prod-headers.log`）：web 的 `/`、`/admin/login`、`/appointment` 都回 200，且都帶 `X-Frame-Options: SAMEORIGIN`、`Content-Security-Policy: frame-ancestors 'self'`、`X-Content-Type-Options: nosniff`、`cache-control: no-store`；直接對 API（3000）請求 `/api/docs`、`/api/docs-json` 都回 404。qa-security 留下的「正式 build 未重建確認」安全標頭項目以此結案。〔QA-OPS〕以根目錄 `npm start`（`WEB_BUILD_DIR=build-qaops`）啟動，U04 檢查 52 項全部通過（`logs/u04.log`、`<scratchpad>/qa/shots/qa-ops/u04-*.png`）。正式模式的其他證據：帶 `NODE_ENV=development` 與範例 `SESSION_SECRET` 執行 `npm run start:api` 時被拒，訊息是「正式環境不可使用 .env.example 的範例值」；HTML 沒有 `/@vite/client` |
| 14 | `npm run test:e2e`（先執行 #12） | 桌面與手機瀏覽器流程（見 §3、§4） | 通過 | 〔E2E〕所有 agent 停手後由 main 執行，最後一次 70 項全部通過（20:38:42 開始，115 秒，`test-e2e.log`）。前兩次：第 1 次 64 通過、6 失敗，原因是 qa-admin 讓預約編號本身成為詳細頁連結，「查看與處理」只留在手機卡片，桌面的 E2E helper 找不到舊按鈕；main 改了 `tests/e2e/support/booking.ts:420` 與 `tests/e2e/specs/dashboard.spec.ts:48`。第 2 次 69 通過、1 失敗，是 `content-publish.spec.ts` 下架對話框的競態；main 改 `apps/web/src/components/admin/content/WorkflowActions.tsx`，等影響範圍查詢完成後才繼續，並重新建置 web。最後另以 `--repeat-each=5` 重跑 `content-publish.spec.ts`，20 項全部通過（`test-e2e-content-publish-x5.log`） |
| 15 | `npm run backup -- --output <獨立測試目錄>` | 在獨立測試 DB／storage 建立內容、預約、圖片後備份；manifest 與 SHA-256 核對（O02、O03） | 通過 | 〔QA-OPS〕先在 `nantiangong_manual_qaops` 建立預約、上傳圖片、發布有封面的活動，並留下未接受的邀請、未使用的重設連結與登入，再執行 `npm run backup -- --output storage-test/qaops/backups/qaops-backup-1`：exit 0，311 檔、2.7 GiB、89.7 秒（`logs/setup-data.log`、`backup-1.log`）。備份期間永久刪除媒體回 409 MAINTENANCE_LOCKED（`purge-during-backup.log`）。中斷的備份與缺檔的備份都標成不可用（`backup-killed.log`、`backup-missing-media.log`）。整合測試 o02、o03 也通過 |
| 16 | `npm run restore -- --input <同上>` | 需明確確認才覆寫；還原後資料與媒體可查，舊登入與未用 Token 已撤銷（O02、O03） | 通過 | 〔QA-OPS〕互動輸入目標 DB 名稱，還原到 `nantiangong_manual_qaops_restore`：exit 0，13.3 秒，輸出「已登出 1 個登入、撤銷 2 個未使用的邀請／重設連結」。各表筆數與來源相同，310 個媒體檔的 sha256 相同，公開 SSR 與封面圖正常；舊登入都回 401，未使用的邀請與重設連結回 400 TOKEN_INVALID（`restore-interactive.log`、`verify-restore.log`）。9 種錯誤輸入都在覆寫前被拒，也沒有產生還原前備份：路徑不在 BACKUP_ROOT、未確認、確認名稱不符、manifest 壞掉、缺 manifest、衍生圖 SHA 不符、遠端主機、非 Compose 的 port、目標沒有資料表（`restore-neg-*.log`） |

### 2.1 證據代號

`<scratchpad>` 指 `C:\Users\d93xj\AppData\Local\Temp\claude\s\185123655038\scratchpad`。這是驗收期間的暫存目錄，重新開機或清理後可能消失，需要長期保存的 log 要另外複製。

| 代號 | 內容 | 時間 | 位置 |
| --- | --- | --- | --- |
| 〔MAIN-FINAL〕 | 所有 agent 停手後，main 在主工作樹依序執行：`npm run lint`、`npm run typecheck`、`npm test`、`npm run contracts:check`、`npm run db:drift`（全部 exit 0）；`npm run test:integration`、`npm run build`（都 exit 0）；接著是〔E2E〕。之後：根目錄 `npm start`（開發 DB）、照 README 執行 `npm run dev`、官網巡檢（10 個網址 × 1280／390）、後台巡檢（暫時 DB、主管身分，18 個網址 × 1280／390，暫時 DB 事後已刪除） | 2026-12-09 20:25:54–20:26:43（第一段）、20:26:52–20:30:46（整合與 build）、20:41–20:48（啟動與巡檢） | `<scratchpad>/final-run/`：`summary.txt`（各步驟時間與 exit code）、各指令的 `.log`、正式模式回應標頭 `prod-headers.log`（21:01:10）、`walk/report.json` 與 `walk/*.png`、`walk-admin/report.json` |
| 〔DV-RECHECK〕 | main 在第一段之後又改了 `tests/e2e/support/booking.ts`、`tests/e2e/specs/dashboard.spec.ts`（20:34）與 `apps/web/src/components/admin/content/WorkflowActions.tsx`（20:38）。doc-verify 在這之後於主工作樹重跑 `npm run lint`、`npm run typecheck`，都是 exit 0 | 2026-12-09 20:52:57–20:53:29 | `<scratchpad>/docverify/final-recheck.txt`、`final-lint.log`、`final-typecheck.log` |
| 〔E2E〕 | main 在最後一輪執行 `npm run test:e2e`（先完成〔MAIN-FINAL〕的根目錄 build，改 `WorkflowActions.tsx` 後重新建置 web）：16 個 spec、35 個測試，在 desktop-chromium 與 mobile-chromium 各跑一次，共 70 項全部通過，6 個 worker，耗時 1.9 分鐘，沒有重試。§4 各 spec 的通過數已逐列對照這份 log。前兩次（64／70、69／70）的失敗原因與修正見 §2 #14。舊紀錄：e2e-flows 在 00:53 也跑過一次 70 項全部通過，但早於第二天的修正，只當歷史紀錄 | 2026-12-09 20:38:42 開始，20:40:37 結束 | `<scratchpad>/final-run/test-e2e.log`；前兩次 `test-e2e-run1.log`、`test-e2e-run2.log`；`content-publish.spec.ts` 重複 5 次 `test-e2e-content-publish-x5.log`；舊紀錄 `<scratchpad>/e2e-sanity/run8.log` |
| 〔INT-帳號〕 | accounts agent 完成時：A01–A06 整合測試 46 項通過 | 2026-12-08～09，模組完成時 | 主控筆記 `<scratchpad>/phase2-notes.md`（accounts DONE） |
| 〔INT-預約〕 | booking-api 完成時：整合 32 項、API 單元 185 項通過 | 同上 | 主控筆記（booking-api DONE） |
| 〔INT-內容〕 | content-tests 完成時：`apps/api/test/content/` 12 檔 82 項全部通過 | 同上 | 主控筆記（content-tests DONE） |
| 〔INT-seed〕 | content-seed 完成時：`apps/api/test/seed/seed.int-spec.ts` 6 項通過 | 同上 | 主控筆記（content-seed DONE） |
| 〔INT-媒體〕 | media 完成時：`apps/api/test/media/` 整合 18 項通過；在獨立 DB 用 61 張照片匯入兩次 | 同上 | 主控筆記（media DONE） |
| 〔INT-維運〕 | ops 完成時：`apps/api/test/ops/` 整合 17 項通過；backup／restore CLI 實際執行 | 同上 | 主控筆記（ops DONE） |
| 〔IMPORT〕 | `npm run media:import -- --manifest assets/photo-index.csv` 在獨立 DB 連跑兩次，以及匯入前後原檔的 SHA-256 清單；另有開發 DB 的匯入 | 2026-12-09 00:29–00:33；開發 DB 在其後 | `<scratchpad>/media/import-run1.log`、`import-run2.log`、`source-before.sha256`、`source-after.sha256`；`<scratchpad>/devdb-media-import.log` |
| 〔INT-全套〕 | 〔MAIN-FINAL〕中的根目錄 `npm run test:integration`（測試 PostgreSQL 55433，資料庫 `nantiangong_test`）：38 檔、231 項全部通過，exit 0，219 秒。之前 qa-api 的完整執行（`-w @nantiangong/api`，資料庫 `nantiangong_test_qaapi`）：00:46、00:55 各有 1 項失敗（O01）；01:0x 那次因暫停中斷；19:28 全部通過（225 項）；19:40 有 1 項失敗，原因是 qa-api2 先加了 media-import 的新斷言、程式還沒改；19:50 全部通過（229 項） | 2026-12-09 20:26:56 開始 | `<scratchpad>/final-run/test-integration.log`；之前幾次在 `<scratchpad>/qa/qa-api-logs/int-full1～6.log`、`<scratchpad>/qa/qa-api.md` |
| 〔CI-4〕 | qa-ci 第 4 輪（HEAD b372bf8，121 個未 commit 的變更）：`npm run lint`、`npm run typecheck`、`npm run contracts:check` 都是 exit 0；api 單元 27 檔 199 項、web 單元 29 檔 257 項全部通過；db:migrate 與 db:drift（No difference）都是 exit 0；contracts、api、web（`WEB_BUILD_DIR=build-qaci`）的 build 都是 exit 0。第 2、3、5 輪（19:28、19:43、20:13）也全部通過，第 5 輪 web 單元為 29 檔 261 項；第 1 輪（01:00）lint 因掃到 build 產物而失敗 | 2026-12-09 19:58:01–19:59:16（第 5 輪 20:13:01–20:14:13） | `<scratchpad>/qa/qa-ci/round-4/`（含 summary.tsv）；`<scratchpad>/qa/qa-ci.md` |
| 〔QA-OPS〕 | qa-ops 在獨立環境照 README 實測：DB 用 `nantiangong_manual_qaops`，還原目標用 `nantiangong_manual_qaops_restore`（都在 55433）；`MEDIA_ROOT`、`BACKUP_ROOT` 放在 `storage-test/qaops*`；API 3134、web 5234 | 2026-12-09 00:45–01:06、19:28–19:55 | `<scratchpad>/qa/qa-ops.md`；指令輸出在 `<scratchpad>/qaops/logs/`、`<scratchpad>/qaops/checks/`；截圖在 `<scratchpad>/qa/shots/qa-ops/` |
| 〔QA-WEB〕 | qa-web 以正式模式在 `nantiangong_manual_qaweb` 上檢查官網（1280 與 390） | 2026-12-09 | `<scratchpad>/qa/qa-web.md`；腳本與輸出在 `<scratchpad>/qa/qaweb/`；截圖在 `<scratchpad>/qa/shots/qa-web/` |
| 〔QA-MEDIA〕 | qa-media 以正式模式檢查後台媒體庫與選圖（主管與一般管理員，1280 與 390） | 2026-12-09 | `<scratchpad>/qa/qa-media.md`；`<scratchpad>/qa/qamedia/`；`<scratchpad>/qa/shots/qa-media/` |
| 〔QA-BOOKING〕 | qa-booking 以正式模式檢查民眾預約四步驟（1280 與 390） | 2026-12-09 | `<scratchpad>/qa/qa-booking.md`；`<scratchpad>/qa/qabooking/`；`<scratchpad>/qa/shots/qa-booking/` |
| 〔QA-A11Y〕 | qa-a11y 的無障礙與手機巡檢（只檢查、不修改） | 2026-12-09 | `<scratchpad>/qa/qa-a11y.md`；`<scratchpad>/qa/a11y/`；`<scratchpad>/qa/shots/qa-a11y/` |
| 〔QA-SEC〕 | qa-security 的資安審查與實測（只檢查、不修改） | 2026-12-09 | `<scratchpad>/qa/qa-security.md`；`<scratchpad>/qa/security/` |
| 〔QA-PERF〕 | qa-perf 的效能與資源檢查 | 2026-12-09 | `<scratchpad>/qa/qa-perf.md`；`<scratchpad>/qa/qaperf/`；`<scratchpad>/qa/shots/qa-perf/` |
| 〔QA-CONTENT〕 | qa-content 以正式模式檢查後台七種內容（活動、服務、神明、道長、首頁、宮廟、網站資訊）的編輯、預覽、送審、發布與錯誤狀態（1280 與 390） | 2026-12-09，結果檔最後更新於 20:16 | `<scratchpad>/qa/qa-content.md`；`<scratchpad>/qacontent/`；`<scratchpad>/qa/shots/qa-content/` |
| 〔QA-ADMIN〕 | qa-admin 以正式模式檢查後台的預約、時段、預約服務設定、帳號與操作紀錄（主管與一般管理員，1280 與 390），並修正發現的問題 | 2026-12-09，結果檔最後更新於 20:24 | `<scratchpad>/qa/qa-admin.md` |
| 〔SA-INT〕 | spec-admin 執行 `npm run test:integration -w @nantiangong/api -- test/accounts test/ops/audit-logs.int-spec.ts test/ops/maintenance-runs.int-spec.ts test/qa/o01-audit-trail.int-spec.ts`（主工作樹）：9 檔、42 項全部通過 | 2026-12-09 19:44:05 開始 | `<scratchpad>/qa/specadmin/f4/int.log` |
| 〔SA-CRAWL〕 | spec-admin 的後台巡檢：web 以 `WEB_BUILD_DIR=build-specadmin` 建置並用 `npm run start -w @nantiangong/web` 正式模式執行，API 在 3141。主管與一般管理員各在 1280 與 390 開 27 個固定網址，桌面另各抽查 60 條頁內連結 | 2026-12-09 19:5x | `<scratchpad>/qa/specadmin/crawl.log`（腳本 `crawl.mjs`）；截圖 `<scratchpad>/qa/shots/spec-admin/main-*.png` |
| 〔LINT〕 | spec-plan 複驗 `npm run lint`：exit 0 | 2026-12-09 19:28 | `<scratchpad>/qa/spec-plan/lint-recheck.txt` |

- 各模組完成時的整合測試是在各自的測試 DB 上執行，之後程式仍有修改，因此 §5 以〔INT-全套〕（最後一輪，20:26）為準。
- §4、§5 的〔E2E〕都是指 20:38 的最後一次執行。
- `playwright-report/index.html` 與 `test-results/e2e/.last-run.json`（20:41:43）是最後那次 `content-publish.spec.ts` 重複 5 次的結果，不是 70 項全套的報告。全套以 `test-e2e.log` 為準。
- 驗收結束後 main 清理了環境：刪除 38 個 `manual_*`／`test_*` 測試資料庫與約 26 GB 的 `storage-test` 複本，只保留 `nantiangong_test` 與 `nantiangong_e2e`。所以本文件提到的 `nantiangong_manual_qaops`、`nantiangong_manual_qaweb` 等資料庫已不存在，證據以 `<scratchpad>` 的 log 與截圖為準。

## 3. E2E 測試環境

- 設定在 `tests/e2e/playwright.config.ts`，測試放在 `tests/e2e/specs/`，helper 放在 `tests/e2e/support/`。
- 執行步驟：先 `npm run build`，再 `npm run test:e2e`。也可以設定 `E2E_BUILD=1`，讓 E2E 自動先建置。
- 每次執行時，API 啟動前會先完成以下步驟（`support/start-api.ts` 呼叫 `support/prepare-environment.ts`）：
  1. 安全檢查：資料庫名稱必須含 e2e 或 test、位於本機，而且不是根 `.env` 的 `DATABASE_URL`。
  2. 刪除並重建資料庫。
  3. 清空 storage。
  4. 執行 `db:migrate`、`db:seed`。
- API 以 `npm run start -w @nantiangong/api`（`apps/api/scripts/start.mjs`）啟動，web 以 `npm run start -w @nantiangong/web`（`apps/web/server.ts`）啟動。兩者一律以 `NODE_ENV=production` 執行，任何環境變數都不能改變。

| 項目 | 預設值 | 覆寫變數 |
| --- | --- | --- |
| 資料庫 | 測試 PostgreSQL `127.0.0.1:55433` 上的 `nantiangong_e2e`，每次重建 | `E2E_DB_NAME`、`E2E_DATABASE_URL` |
| API | `http://127.0.0.1:3300` | `E2E_API_PORT` |
| 官網／後台 | `http://localhost:5300`（即 APP_ORIGIN） | `E2E_WEB_PORT` |
| 媒體與備份 | `storage-test/e2e/<資料庫名>/media`、`…/backups`，每次清空 | 隨資料庫名稱變動 |
| Mailpit | `http://127.0.0.1:8025`，與開發共用，以每個測試唯一的收件人隔離 | `E2E_MAILPIT_URL`、`E2E_SMTP_HOST`、`E2E_SMTP_PORT` |
| db:migrate／db:seed 子程序的 `NODE_ENV` | `production` | `E2E_NODE_ENV`（只影響這兩個子程序；API 與 web 固定為 production） |
| 瀏覽器 | `desktop-chromium`、`mobile-chromium`（390×844） | `E2E_WORKERS`、`E2E_RETRIES` |

- 測試失敗時，trace 與截圖保留在 `test-results/e2e/`。只有使用設定檔預設的 reporter 時，才會在 `playwright-report/` 產生 HTML 報告；指令另外加 `--reporter` 就不會產生。
- E2E 的請求都來自同一個 IP，因此把登入與公開表單的限流調高到 1000 次，避免測試互相干擾。限流行為改由整合測試驗證：`apps/api/test/auth.int-spec.ts`「超過設定次數回 429 RATE_LIMITED」、`accounts/a02-authorization.int-spec.ts`「限流：…回 429」、`booking/appointments-public.int-spec.ts`「限流：公開申請超過上限回 429」。

## 4. 必跑瀏覽器流程

表中的 spec 都在 `tests/e2e/specs/`。每個測試都在 desktop-chromium 與 mobile-chromium 各跑一次。

| 流程 | spec（測試數） | 對應 ID | 結果 | 證據 |
| --- | --- | --- | --- | --- |
| 正式 build 健康檢查：首頁 SSR、/admin 導向登入、404、代理登入 | `smoke.spec.ts`（4） | U04（部分） | 通過 | 〔E2E〕8／8 |
| 民眾預約 → 主管確認／取消 → 名額更新；額滿退回時段步驟 | `booking-flow.spec.ts`（3） | B03、B06、U05 | 通過 | 〔E2E〕6／6 |
| 管理員編輯草稿 → 送審 → 主管預覽／發布 → 匿名官網 SSR 更新；下架後 404 | `content-publish.spec.ts`（2） | C01、C02、C03、U05 | 通過 | 〔E2E〕4／4 |
| 邀請、重設密碼、角色阻擋、停用與改角色後舊登入失效、登出後不顯示快取 | `accounts.spec.ts`（6） | A01、A03、A04、A06、C07 | 通過 | 〔E2E〕12／12 |
| 媒體上傳／選圖／焦點、引用刪除限制與手機操作 | `media.spec.ts`（3） | M03、M04、M05、U01 | 通過 | 〔E2E〕6／6 |
| 正式模式完整流程：民眾申請 → 主管確認 → 編輯活動 → 預覽 → 發布 → 匿名 SSR | `full-flow.spec.ts`（1） | U05 | 通過 | 〔E2E〕2／2 |
| 逾 24 小時的待確認預約 | `dashboard.spec.ts`（1） | D01 | 通過 | 〔E2E〕2／2 |
| 公開預約的錯誤情境：驗證錯誤、暫停受理、網路中斷重送 | `public-booking.spec.ts`（2） | B06 | 通過 | 〔E2E〕4／4 |
| 兩人同時編輯同一草稿 | `content-conflict.spec.ts`（1） | C04 | 通過 | 〔E2E〕2／2 |
| 首頁主視覺、焦點、區塊順序 | `homepage.spec.ts`（1） | H01 | 通過 | 〔E2E〕2／2 |
| 網站資訊發布 | `site-settings.spec.ts`（1） | H02、W01、W02 | 通過 | 〔E2E〕2／2 |
| 法會活動 | `events.spec.ts`（2） | E01 | 通過 | 〔E2E〕4／4 |
| 新服務上線 | `services.spec.ts`（1） | V01 | 通過 | 〔E2E〕2／2 |
| 鍵盤操作 | `keyboard.spec.ts`（3） | U02 | 通過 | 〔E2E〕6／6 |
| 後台錯誤狀態 | `admin-errors.spec.ts`（2） | U03 | 通過 | 〔E2E〕4／4 |
| 直接開網址、刷新與返回 | `deep-links.spec.ts`（2） | U04 | 通過 | 〔E2E〕4／4 |

## 5. 驗收對照表

驗證方式的縮寫：

- 「E2E」：Playwright，`tests/e2e/specs/*.spec.ts`，執行 `npm run test:e2e`。
- 「整合」：`apps/api/test/**/*.int-spec.ts`，執行 `npm run test:integration`，使用真實 PostgreSQL。
- 「單元」：`apps/api/src/**/*.spec.ts`、`apps/web/src/**/*.test.ts`，執行 `npm test`。
- 「人工」：照寫明的步驟操作並截圖。
- 「」內是測試名稱，太長的以「…」省略。同一檔案的測試全部對應同一個 ID 時，寫「全部 N 項」。

| ID | 摘要 | 驗證方式 | 結果 | 證據 |
| --- | --- | --- | --- | --- |
| D01 | 超過 24 小時的 PENDING 預約：總覽與列表筆數一致，點提醒可看到該預約，狀態與名額保留 | E2E：`tests/e2e/specs/dashboard.spec.ts`「等待逾 24 小時的待確認預約：總覽與列表筆數一致，可點進該預約，狀態與名額不變」；整合：`apps/api/test/booking/appointments-admin.int-spec.ts`「B03／D01：超過 24 小時的待確認不自動失效，總覽與列表筆數一致且仍占名額」 | 通過 | 〔E2E〕；〔INT-全套〕；〔QA-ADMIN〕1280／390 人工實測：總覽「等待逾 24 小時」與列表筆數一致，點進去仍是待確認、名額保留，返回列表保留篩選 |
| B01 | 兩服務共用 capacity=1 時段，20 個不同 key 平行申請，只成功一筆、只有一筆占用 | 整合：`apps/api/test/booking/appointments-public.int-spec.ts`「B01：兩個服務共用 capacity=1 時段，20 個不同 key 平行申請只有一筆成功、一筆占用」 | 通過 | 〔INT-全套〕 |
| B02 | 同 key 同 payload 併發或重試回同一回執；不同 payload 回 409；同電話不同對象可各自申請 | 整合：`apps/api/test/booking/appointments-public.int-spec.ts`「B02：同 key 同內容併發與重試回同一回執且只占一個名額；不同內容回 409；同電話不同對象可各自申請」「B02：同 key 改送到另一個時段（不同內容）也是 409，不會誤判成額滿」 | 通過 | 〔INT-全套〕 |
| B03 | PENDING 先占名額；確認不增加占用；取消／拒絕只釋放一次；超過 24 小時不自動失效 | 整合：`apps/api/test/booking/appointments-admin.int-spec.ts`「B03：待確認先占名額；確認不增加占用；取消只釋放一次；終態不能再轉換」「B03：不受理需原因並釋放名額…」「B03／D01：超過 24 小時的待確認不自動失效…」；E2E：`tests/e2e/specs/booking-flow.spec.ts`「民眾四步驟送出申請…名額先被占用」「主管確認後名額維持占用，取消後釋放一次；公開時段跟著更新」 | 通過 | 〔INT-全套〕；〔E2E〕；〔QA-BOOKING〕前台人工實測：PENDING 先占名額，確認不增加占用，取消與不受理各只釋放一次（`06-admin-capacity.mjs`、截圖 `06-*`） |
| B04 | 兩位管理員同時確認／取消同一預約，只有 version 相符者成立，時間軸正確 | 整合：`apps/api/test/booking/appointments-admin.int-spec.ts`「B04：兩位管理員同時確認／取消同一預約，只有一個成立，時間軸正確」 | 通過 | 〔INT-全套〕 |
| B05 | 改期搶最後名額時不超收；改期失敗不改原 slot／status | 整合：`apps/api/test/booking/appointments-admin.int-spec.ts`「B05：改期到最後名額與另一筆申請競爭不超收；失敗時原時段與狀態不變」，另有「改期：同時段換服務扣除自己的占用；服務不符、關閉、換成未開放的服務都保留原預約」 | 通過 | 〔INT-全套〕 |
| B06 | 手機完成四步；驗證錯誤、網路失敗、額滿與成功；公開回應不含內部資料 | E2E：`tests/e2e/specs/booking-flow.spec.ts`（四步驟成功、額滿退回時段步驟並保留聯絡資料；mobile-chromium 為 390px）、`tests/e2e/specs/public-booking.spec.ts`「未選擇或格式錯誤時，在欄位旁提示並聚焦第一個錯誤；暫停受理的時段不可選」「送出時網路中斷：資料保留，重送沿用同一個防重 key，只建立一筆申請；回執不含個資」（網路失敗以 `page.route` 模擬）；整合：`apps/api/test/booking/appointments-public.int-spec.ts`「B06（API）：回執只含編號、狀態與申請項目；公開時段不含申請人或內部資料」、`apps/api/test/qa/public-exposure.int-spec.ts`「官網內容、時段、預約回執與健康檢查：沒有內部鍵…」 | 通過 | 〔E2E〕；〔INT-全套〕（含 `qa/public-exposure.int-spec.ts`）；〔QA-BOOKING〕正式模式人工實測，桌面與 390px 都跑過：四步驟（含純鍵盤）、驗證錯誤、額滿（兩個 context 搶最後一個名額）、離線與 503 後用同一個防重 key 重送只建立一筆；回執與公開時段不含內部欄位或個資。先前發現的兩處前後端驗證不一致（全形括號電話、罕用字字數）已修正，並補了單元測試（`lib/phone.test.ts`、`components/appointment/form.test.ts`） |
| S01 | 併發建立重疊時段被 DB 限制擋下；相接時段可建立 | 整合：`apps/api/test/booking/slots.int-spec.ts`「S01：併發建立重疊時段被資料庫限制阻擋；相接時段可建立」；`apps/api/test/database.int-spec.ts`「時段：允許前後相接，重疊時以 exclusion constraint 拒絕並對應 409」 | 通過 | 〔INT-全套〕（含 `database.int-spec.ts`） |
| S02 | 與申請同時下調容量或關閉，結果符合鎖定規則；既有預約仍可查 | 整合：`apps/api/test/booking/slots.int-spec.ts`「S02：與申請同時下調容量，結果符合鎖定規則（有效數不超過容量）」「S02：與申請同時關閉時段，既有預約保留且可查」 | 通過 | 〔INT-全套〕 |
| S03 | 特殊日服務只出現有加入該服務的時段；台北跨日邊界正確 | 整合：`apps/api/test/booking/slots.int-spec.ts`「S03：特殊日服務只出現在加入該服務的時段；台北跨日邊界正確」；單元：`apps/api/src/common/time/taipei-time.spec.ts`（全部 6 項，含「UTC 16:00 之後屬於台北的隔天」）、`apps/api/src/modules/slots/slot-time.spec.ts`（全部 4 項，含「instant 轉台北日期與時間（跨 UTC 日）」） | 通過 | 〔INT-全套〕；〔MAIN-FINAL〕api 單元 27 檔 199 項全部通過 |
| C01 | 編輯已公開活動並 autosave 後，匿名 API／SSR 仍是舊版，登入預覽顯示新稿 | 整合：`apps/api/test/content/c01-draft-preview.int-spec.ts` 全部 4 項；E2E：`tests/e2e/specs/content-publish.spec.ts`「ADMIN 編輯已公開活動並送審，主管從待審清單預覽後發布，匿名 SSR 立即更新」 | 通過 | 〔INT-全套〕；〔E2E〕；〔QA-CONTENT〕UI 實測（1280／390） |
| C02 | ADMIN 不能發布、下架、封存或還原；SUPERVISOR 可完成流程並留紀錄 | 整合：`apps/api/test/content/c02-permissions-workflow.int-spec.ts` 全部 9 項；E2E：`tests/e2e/specs/content-publish.spec.ts` 兩項（ADMIN 送審、主管發布；「ADMIN 看不到下架與封存，API 回 403…」） | 通過 | 〔INT-全套〕；〔E2E〕；〔QA-CONTENT〕UI 實測：七種內容 ADMIN 都看不到發布、下架、封存與發布排序，直接呼叫 API 回 403 |
| C03 | 發布後官網內容、OG、title、sitemap 立即正確，不需重新 build；下架後回 404 | 整合：`apps/api/test/content/c03-publish-visibility.int-spec.ts` 全部 5 項；E2E：`tests/e2e/specs/content-publish.spec.ts`（檢查 SSR HTML 的 title、og:title 與 `/sitemap.xml`；「…主管下架後官網回 404 並移出 sitemap」） | 通過 | 〔INT-全套〕；〔E2E〕 |
| C04 | 兩人保存同一 version，較晚提交收到 409，本機輸入保留，不會被無聲覆蓋 | 整合：`apps/api/test/content/c04-edit-conflict.int-spec.ts` 全部 4 項；E2E：`tests/e2e/specs/content-conflict.spec.ts`「兩人同時編輯同一草稿：較晚儲存者看到版本衝突，輸入保留，不會無聲覆蓋」（兩個 browser context） | 通過 | 〔INT-全套〕；〔E2E〕；〔QA-CONTENT〕UI 實測：兩個 context，1280／390，「覆寫」與「重新載入」都可用 |
| C05 | restore 只改工作草稿，重新發布後才生效；舊版本仍可查看 | 整合：`apps/api/test/content/c05-revisions.int-spec.ts` 全部 3 項 | 通過 | 〔INT-全套〕；〔QA-CONTENT〕UI 實測：還原後草稿回到舊內容、公開版不變，重新發布後才生效 |
| C06 | 發布排序不會連帶發布未審文字；Tiptap 未知節點與不允許的 URL 被拒；公開 renderer 不輸出任意 HTML | 整合：`apps/api/test/content/c06-validation-order.int-spec.ts`（「C06 長文拒絕：…」逐項、「C06 發布排序：已發布項目只套用新順序（不發布未審文字）…」等）；單元：`apps/api/src/modules/content/validation/rich-text.spec.ts`（後端 allowlist）、`apps/web/src/lib/rich-text/rich-text.test.ts`（公開 renderer：「未知節點與其子節點都不輸出」「危險連結只保留文字，不輸出 <a>」「文字內容一律跳脫，不會變成 HTML」等） | 通過 | 〔INT-全套〕；〔MAIN-FINAL〕api 單元 27 檔 199 項與 web 單元 29 檔 261 項全部通過（含 `rich-text.spec.ts`、`rich-text.test.ts`）；〔QA-SEC〕XSS 實測：renderer 與 SSR 都會跳脫，Playwright 沒有觸發 dialog |
| C07 | 未登入預覽或取得草稿媒體遭拒；私人 cache 不跨帳號；登出後不能靠快取繼續操作 | 整合：`apps/api/test/content/c07-preview-access.int-spec.ts` 全部 5 項；E2E：`tests/e2e/specs/accounts.spec.ts`「登出後回上一頁不會顯示快取的私人資料（C07）」 | 通過 | 〔INT-全套〕；〔E2E〕 |
| C08 | 同時發布引用與下架被引用內容，不產生失效的公開關聯；單筆核心設定不能整筆下架 | 整合：`apps/api/test/content/c08-t02-references.int-spec.ts` 中以「C08」開頭的 7 項（含「C08 同時「發布引用道長的首頁」與「下架該道長」：只有一方成功…」「C08 單筆核心設定（首頁、宮廟、網站資訊）不能整筆下架或封存…」） | 通過 | 〔INT-全套〕 |
| H01 | 替換 hero、調整焦點與區塊順序後預覽可見；發布後桌面與手機呈現一致 | E2E：`tests/e2e/specs/homepage.spec.ts`「首頁：換主視覺、調焦點與區塊順序，預覽可見；發布後桌面與手機一致」（兩個 project 都跑）；人工：目視截圖 | 通過 | 〔E2E〕；〔QA-WEB〕人工目視：在後台換主視覺、把焦點設為 0.5／0.55、把「道長」上移。預覽與發布後的 object-position 都是 50% 55%，桌面與手機一致；區塊順序在預覽與官網都生效（截圖 `preview-home-*.png`、`r1-desktop-home.png`、`r1-mobile-home.part*.png`）；〔QA-CONTENT〕UI 實測（1280／390） |
| H02 | 發布新電話／宮名後，Header、Footer、首頁、聯絡、LINE 連結／地圖／結構化資料一併更新，沒有硬編碼舊值 | E2E：`tests/e2e/specs/site-settings.spec.ts`「網站資訊：草稿不影響官網；發布後頁首、頁尾、聯絡頁、LINE 連結、地圖與 JSON-LD 一併更新」；整合：`apps/api/test/content/site.int-spec.ts`「H02 發布新電話與宮名後，公開聚合資料全部更新…」「H02 地址與地圖連結由規範欄位計算」 | 通過 | 〔E2E〕；〔INT-全套〕；〔QA-WEB〕人工實測：發布新電話、LINE、地址、宮名、網站標題後，10 個公開頁的 Header、Footer、首頁、聯絡、JSON-LD、title、og:site_name 都換成新值（`qaweb/site-settings.txt`）。印章 Logo 上的「道禾室光」是寫死的圖形，見 §5.1；〔QA-CONTENT〕UI 實測 |
| E01 | 新活動經草稿、預覽、發布後出現在列表、詳細、首頁及 sitemap；到期後歸入過去 | E2E：`tests/e2e/specs/events.spec.ts` 全部 2 項；整合：`apps/api/test/content/events.int-spec.ts` 中以「E01」開頭的 3 項（含到期分類「E01 依台北日期分類：過去日期歸入已結束…」） | 通過 | 〔E2E〕；〔INT-全套〕；〔QA-WEB〕人工實測：草稿階段匿名 404；預覽回 200 並帶 noindex；發布後出現在列表、詳細、首頁、sitemap；過去日期的活動歸入「過去」；〔QA-CONTENT〕UI 實測 |
| E02 | 複製、下架、封存不破壞原版本，不產生重複 slug；活動與預約時段各自可追蹤 | 整合：`apps/api/test/content/events.int-spec.ts` 中以「E02」開頭的 4 項 | 通過 | 〔INT-全套〕；〔QA-CONTENT〕UI 實測：複製後 slug 不重複，原活動版本不變 |
| V01 | 新服務要先發布、開啟預約並配置時段才能申請；改文案不改既有預約的身分 | E2E：`tests/e2e/specs/services.spec.ts`「新服務：發布、開啟預約並配置時段後才能申請；改名後既有預約仍保留申請時的服務名稱」；整合：`apps/api/test/qa/v01-service-onboarding.int-spec.ts` 全部 2 項 | 通過 | 〔E2E〕；〔INT-全套〕（含 `qa/v01-service-onboarding.int-spec.ts`）；〔QA-CONTENT〕UI 實測：新服務發布後預設不開放預約，預約頁不出現 |
| V02 | 下架服務後停止新申請，原預約與名額紀錄保留，主管可人工處理 | 整合：`apps/api/test/content/v02-service-unpublish.int-spec.ts` 全部 4 項；`apps/api/test/booking/appointments-public.int-spec.ts`「V02：服務下架或預約關閉後新申請被拒，既有預約與名額保留，主管可處理」 | 通過 | 〔INT-全套〕 |
| T01 | 主祀、九位陪祀、四位護法及道長資料可依來源初始化；未審草稿不在匿名回應中 | 整合：`apps/api/test/content/t01-seed.int-spec.ts` 全部 5 項、`apps/api/test/seed/seed.int-spec.ts` 全部 6 項；人工：全新初始化後核對官網 | 通過 | 〔INT-全套〕（`t01-seed.int-spec.ts`、`seed/seed.int-spec.ts`）。人工：〔MAIN-FINAL〕main 在重新初始化的開發 DB 上核對官網 /about 與首頁：主祀文衡聖帝、陪祀 9 位、護法 4 位，名稱與順序都和舊網站 `src/data/deities.ts`（git HEAD）一致；道長陳聖禾（法號羅迺、台北正一道派）與舊網站 `src/data/site.ts` 一致；神明介紹的草稿沒有發布，官網顯示「詳細介紹請洽本宮」。doc-verify 用 `final-run/walk/desktop-about.png` 對照 `git show HEAD:src/data/deities.ts`，陪祀依序為清水祖師、東嶽大帝、地藏王菩薩、三奶夫人、包府千歲、濟公禪師、魁星老爺、朱熹夫子、至聖先師，護法依序為陰郊元帥、黑虎將軍、關平將軍、周倉將軍，與舊資料相同 |
| T02 | 調整分類、排序或精選引用依發布流程生效；有引用時不能封存成失效的公開關聯 | 整合：`apps/api/test/content/c08-t02-references.int-spec.ts` 中以「T02」開頭的 4 項 | 通過 | 〔INT-全套〕；〔QA-CONTENT〕UI 實測：分類改動發布後才生效；封存被引用的主祀時列出引用並擋下 |
| W01 | 更新 LINE 後官網所有 LINE 連結一致；更新地址後地圖與 JSON-LD 一致 | E2E：`tests/e2e/specs/site-settings.spec.ts`（同 H02 那一項，檢查 LINE 連結、地圖連結與 JSON-LD） | 通過 | 〔E2E〕；〔QA-WEB〕人工實測：LINE 連結與 QR Code 一致（用同一個 qrcode 函式庫重算 SVG path 比對；聯絡頁的 QR Code 已在 2026-12-26 改版時移除），地圖與 JSON-LD 的地址都是新值；〔QA-CONTENT〕UI 實測 |
| W02 | 站台設定草稿不影響公開資訊；SSR head、canonical 及 OG 由已發布資料產生 | E2E：`tests/e2e/specs/site-settings.spec.ts`（同上，檢查 SSR HTML）；整合：`apps/api/test/content/site.int-spec.ts`「W02 站台設定草稿不影響公開資訊…」「W02 單頁 SEO 未填時為 null…」 | 通過 | 〔E2E〕；〔INT-全套〕；〔QA-WEB〕人工實測：草稿存好但還沒發布時，公開頁只出現舊值；發布後 title、og:site_name、canonical、og:image 都由已發布資料產生；〔QA-CONTENT〕UI 實測 |
| M01 | 同一份 manifest 匯入兩次不產生重複資產；失敗與缺檔明確回報，不改原始素材 | 人工：§2 #5，61 張連跑兩次；整合：`apps/api/test/media/media-import.int-spec.ts`「逐列驗證後匯入；第二次全部判為重複；失敗明確列出；來源檔不變」「全部成功時維護紀錄為 SUCCEEDED；manifest 缺欄位直接失敗」 | 通過 | 〔QA-OPS〕（§2 #5）；〔IMPORT〕；〔INT-全套〕 |
| M02 | 偽裝格式、超限圖與損壞圖遭拒；處理失敗可重試，不留下缺檔的 READY 紀錄 | 整合：`apps/api/test/media/media-upload.int-spec.ts` 全部 8 項（含「偽裝格式、損壞圖、不支援格式皆拒絕…」「超過像素或檔案大小上限回 413」「處理失敗標 FAILED、沒有衍生圖也不能被取用；重試後 READY」） | 通過 | 〔INT-全套〕；〔QA-MEDIA〕UI 實測：偽裝格式回 415、截斷檔回 400、超像素與 80 MiB 的檔案回 413，被拒的檔案都沒有 DB 紀錄；處理失敗時是 FAILED、0 張衍生圖，重試後變 READY；全庫沒有缺衍生圖的 READY 紀錄 |
| M03 | 手機官網使用適當的衍生圖、照片已轉正，焦點預覽與發布結果一致 | E2E：`tests/e2e/specs/media.spec.ts`「上傳照片後等待處理完成；衍生圖已依 EXIF 方向轉正」「在活動編輯頁選圖並設定焦點；發布後官網用衍生圖與同一焦點…」（mobile-chromium 檢查不載入 w2400）；人工：目視 | 通過 | 〔E2E〕；人工目視：〔QA-MEDIA〕EXIF 方向 6 的圖在詳細頁與官網都已轉正，官網 hero 的 object-position 90% 10% 與後台設定一致（截圖 `public-hero-desktop`、`public-hero-mobile`）；〔QA-WEB〕手機依 sizes 選到合適的衍生圖；〔QA-PERF〕390px、DPR2 下全程沒有載入 w2400 或原檔。qa-media 指出後台裁切預覽的比例（16:9）和官網（4:3／5:4）不一致；qa-content 已改成依用途切換預覽比例，與官網元件一致（`USAGE_PREVIEWS`，有單元測試），比例清單是否符合宮方期望列在 §5.1 |
| M04 | 有草稿或歷史版本引用時刪除遭拒；同時新增引用與刪除不破壞關聯；回收、還原與永久刪除符合權限 | 整合：`apps/api/test/media/media-delete.int-spec.ts` 全部 5 項、`apps/api/test/content/c08-t02-references.int-spec.ts` 中「C08 媒體：…」4 項；E2E：`tests/e2e/specs/media.spec.ts`「被草稿引用的圖片不能回收並列出使用位置；未引用者主管可回收與還原，ADMIN 無權」 | 通過 | 〔INT-全套〕；〔E2E〕；〔QA-MEDIA〕UI 實測：有引用時回收被拒，並列出使用位置；回收、還原、永久刪除的流程正常；一般管理員看不到操作，直接打 API 回 403 |
| M05 | 匿名無法下載原檔或草稿專用圖；目前的公開圖可正常載入 | 整合：`apps/api/test/media/media-access.int-spec.ts` 全部 3 項、`apps/api/test/content/c07-preview-access.int-spec.ts`「C07 只被草稿引用的圖片：匿名拒絕、登入可看…」；E2E：`tests/e2e/specs/media.spec.ts`「在活動編輯頁選圖並設定焦點；發布後…匿名可載入公開圖」 | 通過 | 〔INT-全套〕；〔E2E〕；〔QA-MEDIA〕、〔QA-WEB〕、〔QA-SEC〕人工實測：匿名讀原檔回 401，草稿專用圖與未引用的圖回 404，公開圖回 200 |
| A01 | bootstrap 不含預設帳密；主管邀請 → Mailpit 收信 → 接受 → 登入 | 人工：§2 #4；整合：`apps/api/test/accounts/a01-bootstrap-invite.int-spec.ts` 全部 4 項；E2E：`tests/e2e/specs/accounts.spec.ts`「主管邀請新管理員：收信、設定密碼、新帳號登入；同一邀請連結不能再用」（Mailpit helper） | 通過 | 〔INT-全套〕；〔E2E〕；〔QA-OPS〕人工實測（§2 #4）：bootstrap 沒有預設帳密，互動輸入不回顯。正式模式下，主管在 UI 邀請 → Mailpit 收到信 → 在 390px 接受邀請並設定密碼 → 新管理員登入成功；同一個連結再用會顯示失效（`logs/a01.log`、`a01-rerun2.log`、`<scratchpad>/qa/shots/qa-ops/a01-*`） |
| A02 | 未登入或錯角色操作回 401／403；缺少或錯誤的 CSRF 遭拒 | 整合：`apps/api/test/accounts/a02-authorization.int-spec.ts` 全部 7 項、`apps/api/test/auth.int-spec.ts`「未登入存取私人端點回 401 UNAUTHENTICATED」「ADMIN 存取主管端點回 403 FORBIDDEN；SUPERVISOR 可通過」「缺少或錯誤的 CSRF token 回 403 CSRF_INVALID（含登入）」「Origin／Referer 必須等於 APP_ORIGIN；@SkipCsrf 端點仍檢查來源」 | 通過 | 〔INT-全套〕；〔QA-SEC〕API 權限矩陣（匿名 401、ADMIN 403）與 15 種 CSRF 情境 |
| A03 | 邀請／重設 Token 到期、重用、撤銷都失敗；新 Token 可完成流程 | 整合：`apps/api/test/accounts/a03-tokens.int-spec.ts` 全部 5 項；E2E：`tests/e2e/specs/accounts.spec.ts`（邀請與重設連結第二次使用失敗） | 通過 | 〔INT-全套〕；〔E2E〕 |
| A04 | 停用、角色變更、重設密碼後，舊 Cookie 立即失效，私人 Query cache 清除 | 整合：`apps/api/test/accounts/a04-session-revocation.int-spec.ts` 全部 6 項、`apps/api/test/auth.int-spec.ts`「auth_version 改變後舊 Cookie 回 401…」「帳號停用後舊 session 立即失效」；E2E：`tests/e2e/specs/accounts.spec.ts`「主管停用帳號後，該帳號舊登入的下一個請求 401 並導回登入頁」「主管變更角色後…」「重設密碼：…舊登入失效…」 | 通過 | 〔INT-全套〕；〔E2E〕；〔QA-ADMIN〕1280／390 人工實測：改角色、停用、撤銷登入、重設密碼後，舊登入的下一個請求都導回登入頁並顯示「登入已過期」，沒有殘留資料 |
| A05 | 兩位主管同時被降級或停用時，仍保留至少一位 ACTIVE SUPERVISOR | 整合：`apps/api/test/accounts/a05-last-supervisor.int-spec.ts` 全部 7 項（含 4 種兩位主管同時互相變更的組合、「三位主管同時把另外兩位停用：仍至少一位」） | 通過 | 〔INT-全套〕 |
| A06 | 主管邀請遇 SMTP 失敗時有真實錯誤與重送操作；公開忘記密碼一律中性回覆、留下安全的失敗紀錄，不暴露憑證 | 整合：`apps/api/test/accounts/a06-smtp-failure.int-spec.ts` 全部 2 項（模擬 SMTP 失敗）、`apps/api/test/accounts/a03-tokens.int-spec.ts`「忘記密碼：不存在、邀請中、停用的帳號回相同訊息且不寄信」；E2E：`tests/e2e/specs/accounts.spec.ts`「重設密碼：中性回覆…」（存在與不存在的 Email 回覆相同，不存在者不寄信） | 通過 | 〔INT-全套〕；〔E2E〕 |
| O01 | 發布、改期、帳號停用、媒體回收都可查到正確的 actor、時間與必要差異；紀錄不含敏感憑證 | 整合：`apps/api/test/qa/o01-audit-trail.int-spec.ts` 全部 2 項、`apps/api/test/ops/audit-logs.int-spec.ts`「實際操作寫入的紀錄可查到正確 actor、時間與差異（登入、媒體回收）」「紀錄不含密碼、Token、Cookie 等敏感鍵」 | 通過 | 〔INT-全套〕（含 `qa/o01-audit-trail.int-spec.ts` 與 `ops/audit-logs.int-spec.ts`）；〔SA-INT〕；〔QA-SEC〕audit 不含密碼與 token，邀請紀錄的 email 已改成遮罩（`m***@example.com`）。修正前，00:46、00:55 兩次完整執行中 O01 那一項失敗：第 131 行預期 200、實際 403。原因是測試用一般管理員回收媒體，API 的行為是正確的，已改測試。另外 spec-admin 發現後台操作紀錄畫面的變更內容露出未翻譯的欄位名與 enum，這是顯示問題，記在 U03 |
| O02 | 在獨立測試環境建立預約、內容與圖片，備份還原後可查；舊登入與未用 Token 已撤銷 | 整合：`apps/api/test/ops/o02-backup-restore.int-spec.ts` 全部 2 項；人工：§2 #15、#16 | 通過 | 〔INT-全套〕；〔QA-OPS〕CLI 實測（§2 #15、#16） |
| O03 | 備份期間禁止 purge；失敗的備份不列為可用；錯誤目標或損壞的 manifest 在覆寫前被拒 | 整合：`apps/api/test/ops/o03-maintenance-safety.int-spec.ts` 全部 6 項、`apps/api/test/media/media-delete.int-spec.ts`「備份持有維護鎖時永久刪除回 409 MAINTENANCE_LOCKED 並留紀錄」、`apps/api/test/qa/maintenance-lock.int-spec.ts`「還原持有維護鎖的每個階段…永久刪除回 409 MAINTENANCE_LOCKED…」；人工：§2 #15、#16 | 通過 | 〔INT-全套〕（含 `qa/maintenance-lock.int-spec.ts`）；〔QA-OPS〕CLI 實測：備份期間永久刪除回 409；中斷或缺檔的備份標成不可用，restore 也拒絕；9 種錯誤目標或壞 manifest 都在覆寫前被拒（§2 #15、#16） |
| U01 | 桌面與約 390px 手機都能完成登入、預約處理、內容編輯／預覽、媒體選圖與發布 | E2E：`tests/e2e/specs/` 全部 16 個 spec 都在 desktop-chromium 與 mobile-chromium（390×844）執行。登入表單在 `accounts.spec.ts`，預約處理在 `booking-flow.spec.ts`、`dashboard.spec.ts`，內容編輯／預覽在 `content-publish.spec.ts`，選圖與發布在 `media.spec.ts` | 通過 | 〔E2E〕70 項（35 個測試 × 2 個 project）全部通過。人工補充：〔QA-A11Y〕在 1280 與 390 只用鍵盤完成登入、處理預約、編輯活動與選圖送審、主管發布；〔QA-MEDIA〕、〔QA-BOOKING〕、〔QA-WEB〕、〔SA-CRAWL〕各自負責的頁面在 390px 都沒有水平溢出。qa-content 修正了內容列表篩選面板在 390px 的溢出。〔QA-ADMIN〕登入、預約處理、時段、預約服務設定、帳號在 1280／390 都能完成；〔QA-CONTENT〕七種內容的編輯、預覽、選圖、送審、發布在 1280／390 都跑過；〔MAIN-FINAL〕官網 10 個網址與後台 18 個網址在 1280／390 都沒有水平溢出 |
| U02 | 選單、表格操作、對話框與工具列都能用鍵盤操作；焦點、標籤、錯誤描述合理 | E2E：`tests/e2e/specs/keyboard.spec.ts` 全部 3 項；人工：鍵盤巡檢 | 通過 | 〔E2E〕`keyboard.spec.ts` 6／6。〔QA-A11Y〕初次人工巡檢判為失敗，問題有三類：手機選單開啟時焦點跑到背後內容；多個操作後焦點掉到 body；390px 下焦點被固定列或浮動鈕完全遮住。各 agent 修正後，qa-a11y 於 20:15 重建做最後一次完整複驗並判為通過：public、SUPERVISOR、ADMIN × 1280／390 的焦點巡檢沒有錯誤級問題；鍵盤腳本內容頁各 29 項、預約頁各 14 項、離頁與登出提醒 34 項、選圖 11 項、登入錯誤 2 項全部 PASS；沒有焦點被完全遮住。〔QA-ADMIN〕、〔QA-CONTENT〕、〔QA-BOOKING〕、〔QA-MEDIA〕各自範圍的鍵盤操作也通過。剩下的建議級項目與沒測的螢幕閱讀器列在 §5.1 |
| U03 | 後台所有連結、按鈕、表單都有真實功能；空資料、API 失敗、權限失效都看得懂且能恢復 | E2E：`tests/e2e/specs/admin-errors.spec.ts`「預約清單 API 暫時失敗：顯示錯誤與重新載入…」（以 `page.route` 模擬）「不存在的預約與後台網址：顯示找不到並提供返回」；人工：後台逐頁巡檢 | 通過 | 〔E2E〕`admin-errors.spec.ts` 4／4。〔QA-ADMIN〕1280／390 實測 API 500、斷線、503、儲存失敗、401、403、404、篩選無結果，訊息看得懂且能恢復（flow-errors 各 9 項 OK）；修正了確認對話框讓整頁重新整理、手機選單換頁時離頁提醒點不到兩個問題。〔QA-CONTENT〕七種內容的網路失敗與 503 都顯示「儲存失敗」並可重試，衝突可恢復，空狀態清楚。〔QA-MEDIA〕媒體頁的錯誤與空狀態也通過。〔MAIN-FINAL〕後台巡檢：暫時 DB、主管身分，17 個後台頁加活動編輯頁 × 1280／390，沒有 console 錯誤、4xx／5xx、水平溢出，也沒有英文欄位代碼（唯一的英文是 /admin/maintenance 的「SMTP」，屬正常用語）（`walk-admin/report.json`）。spec-admin 指出的操作紀錄露出英文欄位名與 enum 已修正並補了測試。限制：已永久刪除媒體的連結只修了一部分，同一頁看得到永久刪除紀錄時不出連結並標「（已永久刪除）」；刪除紀錄在別頁時，舊紀錄的連結仍會開到「找不到這張照片」，該頁可以返回。完整處理需要 API 提供媒體是否存在的資訊，列在 §5.1 由使用者決定 |
| U04 | build 後以 npm start 執行，直接開官網詳細頁、後台深層頁，刷新與返回正常 | E2E：`tests/e2e/specs/deep-links.spec.ts`「官網服務與活動詳細頁：直接開啟為 SSR，刷新與返回正常」「後台預約詳細頁：登入後直接開啟、刷新與返回列表正常」、`tests/e2e/specs/smoke.spec.ts` 全部 4 項；人工：§2 #13 | 通過 | 〔QA-OPS〕根目錄 `npm start` 實測 52 項（§2 #13）：桌面與 390 直接開官網詳細頁和後台深層頁，重新整理、返回、前進都正常；未登入開後台深層頁會導向登入並帶 `next`。〔E2E〕`deep-links.spec.ts` 4／4、`smoke.spec.ts` 8／8。〔MAIN-FINAL〕在根目錄 `npm start`（開發 DB）下直接開 10 個網址（8 個官網頁、/admin/login 與一個不存在的網址）× 1280／390：不存在的網址回 404，其餘都回 200；沒有 pageerror 或水平溢出；`sitemap.xml`、`robots.txt` 回 200（`walk/report.json`）。〔QA-WEB〕、〔SA-CRAWL〕補充 |
| U05 | 正式模式完成「民眾申請 → 宮方確認 → 編輯活動 → 預覽 → 發布 → 匿名 SSR 更新」 | E2E：`tests/e2e/specs/full-flow.spec.ts`「正式模式完整流程：民眾申請 → 主管確認 → 管理員編輯活動並送審 → 主管預覽、發布 → 匿名 SSR 更新」，對正式 build 執行 | 通過 | 〔E2E〕 |
| U06 | README 提供可重現的初始化、角色使用、Mailpit、素材、測試與維護說明 | 人工：在全新環境照 README 從頭做一次 | 部分通過 | 〔QA-OPS〕在獨立環境照 README 從頭做了一次（`qa/qa-ops.md` 的「README 可重現性紀錄」），與實際不符或漏寫的地方都已修正 README，包括：Docker 啟動、bootstrap 需要互動終端、媒體匯入規則、`db:seed:demo` 的實際內容、`WEB_BUILD_DIR`、backup／restore 的路徑與確認方式、角色與日常操作、素材位置。qa-ops 據此判 U06 通過（`qa-ops.md` 第 24 行）。〔MAIN-FINAL〕main 照 README 執行 `npm run dev`：API 與 web 約 3 秒就緒，/about 正常，開發模式 `/api/docs` 回 200（`npm-dev.log` 有兩者的啟動訊息；/about 與 Swagger 的結果是 main 回報）。缺口：README 第一步 `npm ci`（README:25）依規則沒有執行（§2 #1）；用空資料庫代替空 volume（§2 #3）；README 修正後，沒有人在全新環境再從頭做一次（main 已確認） |
| U07 | 本文件列出全部驗收 ID、驗證方式、結果與證據；未執行不寫成通過 | 人工：交付前核對本表共 49 個 ID 與 §2、§4 的結果 | 通過 | doc-verify 於 20:55–21:00 核對（腳本 `<scratchpad>/docverify/u07check.mjs`）：§5 共 49 個 ID、沒有重複，每列都有驗證方式、結果與證據；結果值都在允許的五種之內；寫「通過」的列都有證據代號；非通過的列都寫明缺口；§5 引用的測試檔全部存在，「」內的測試名稱都能在對應檔案找到；`apps/api/test/` 的 38 個 `*.int-spec.ts` 都包含在〔INT-全套〕的 38 檔內；§4 各 spec 的通過數與〔E2E〕log 逐列比對相符（合計 70）。§2 的 16 個指令都有結果，`npm ci` 維持未執行 |

### 5.1 需要使用者人工確認

以下事項是各 QA 結果檔列出、需要使用者或宮方判斷的：

- 互動式 `admin:bootstrap` 與 `restore` 是用 Windows ConPTY 模擬終端機測的。建議在真正的 Windows Terminal 手動輸入一次，確認密碼不回顯、確認提示清楚（qa-ops）。
- 真實手機的觸控操作，以及螢幕閱讀器（VoiceOver／TalkBack）的朗讀，都沒有測過（qa-a11y、qa-booking）。
- 印章 Logo（`Seal.tsx`、`favicon.svg`）上的「道禾室光」是寫死的圖形，改宮名時不會跟著改（qa-web）。
- 圖片佔位「照片待提供」的說明字壓在背景圖上，對比約 3.5（qa-a11y 結果檔兩處分別寫 3.47、3.62），需要看實際畫面判斷（qa-a11y）。
- qa-a11y 留下的建議級項目：官網部分點擊目標只有 24–40px；`/appointment` 右側欄「LINE 諮詢」的「另開新視窗」提示已加到原始碼，但沒有重建驗證；後台編輯頁在 390px 時固定列會遮住部分焦點，符合 WCAG 2.4.11 AA，不符合 2.4.12 AAA。
- qa-admin 列出要使用者決定的項目：帳號邀請與編輯對話框沒有可直接開啟的網址（admin-spec §1 要求子路由）；後台 `.btn-sm` 高 40px，規格建議手機主要按鈕約 44px；已永久刪除媒體的連結只修了一部分（見 U03）；時段列表沒有分頁（約 110 列）；登出提醒依 main 的決定，有未存變更時登出會先詢問，登入過期時不詢問。
- `npm audit`：正式依賴有 3 個 high，來源是 prisma 7.10.1 → @prisma/config → effect 的 ReDoS，只影響 CLI 解析設定。官方修法是降版到 prisma 6.12，屬破壞性變更，目前只回報、不升級（qa-security）。
- 公開時段 API 會回傳剩餘名額，可以由此推算容量，需要宮方確認是否接受（qa-api、spec-admin）。
- 全形數字的電話（例如「０９１２３４５６７８」）前後端都會拒絕，要不要改成接受需要規格決定（qa-booking）。
- 後台裁切預覽的比例清單是否符合宮方期望（qa-media）。
- spec-admin 整理了 17 項規格不清楚的地方，例如預約列表的預設排序、「今天的預約」是否包含已取消、危險操作是否必填原因，由 main 統一問使用者（`<scratchpad>/qa/spec-admin.md` 的「規格矛盾或不清楚」）。

## 6. 尚待宮方確認

以下內容不由實作者自行補造。未確認前使用既有已知資訊、空值提示，或明確標示的本機展示資料（admin-spec §16）。

| 項目 | 目前處理 | 狀態 |
| --- | --- | --- |
| 官網與後台的正式宮方文字 | 使用既有已知資訊；未知處顯示空值提示 | 待確認 |
| 圖片身分（照片中的人物、神像、場景） | 未確認者不標示身分 | 待確認 |
| 服務費用 | 顯示「費用請洽詢」 | 待確認 |
| 預約政策與營運規則（名額、時段、取消方式） | 採實作計畫 §7.1 的初版營運預設 | 待確認 |
| 開放時間、停車資訊 | 舊網站沒有固定開放時間，沿用舊網站的「參訪前請先聯繫確認」；停車資訊不顯示 | 待確認 |
| 神明介紹內容（舊網站為草稿） | 待宮方審閱後發布 | 待確認 |
| 示範法會活動 | 只當作明確標示的本機展示資料，正式上線前移除 | 待確認 |

## 7. 明確延後項目

| 項目 | 本次做法 | 對驗收的影響 |
| --- | --- | --- |
| 雲端部署（主機、網域、HTTPS） | 只驗本機正式模式（`npm run build` 加 `npm start`）；本機 `SESSION_COOKIE_SECURE=false` | 上雲時要另做部署驗收：HTTPS Cookie、反向代理、備份排程 |
| 影片 | 不處理影片素材；`.mov` 不進版控與媒體庫 | 媒體驗收只涵蓋圖片 |
| 正式 SMTP | 本機與測試的信都寄到 Mailpit | 接上真實供應商後要重驗 A01、A03、A06 的寄信 |
| CI/CD | 不建立自動化 pipeline；所有指令在本機執行，並記錄在 §2。既有的 `.github/workflows/deploy.yml` 是舊 SPA 的 GitHub Pages 流程，本次沒有修改，不能當作新 SSR 全端的部署方式 | 自動化之後要補上 CI 執行紀錄 |

## 8. 規格調整與最後採用的依賴版本

依 [claude-handoff.md](claude-handoff.md) §7、§8 第 1 與第 4 點、[implementation-plan.md](implementation-plan.md) §3 記錄。其他實作細節的取捨由 main 在總報告列出。

### 8.1 相對規格的調整

| 項目 | 規格 | 實際做法 | 理由 |
| --- | --- | --- | --- |
| Node.js | 24 LTS（plan §3） | Node 22.20；engines 為 `^22.18.0 \|\| >=24.0.0` | 使用者已同意改用 Node 22 |
| 本機指令的位置 | 根目錄 `scripts/`（plan §5） | 根目錄沒有 `scripts/`。`admin:bootstrap`、`media:import`、`backup`、`restore` 在 `apps/api/src/cli/`，由根 npm scripts 呼叫。`apps/api/scripts/start.mjs` 讓 API 一律以 production 啟動。`apps/api/scripts/vitest.mjs`、`apps/web/scripts/vitest.mjs` 先把路徑換成實際大小寫再啟動 Vitest | CLI 使用 API 的 Prisma 與設定，所以放在 api workspace。Vitest 包裝是為了避開 Windows 小寫磁碟代號讓 Vitest 載入兩份自身的問題（見檔案註解） |
| Prisma schema | 單一 `apps/api/prisma/schema.prisma`（plan §5 目錄結構） | 依領域拆成 `apps/api/prisma/schema/` 下 6 個檔：base、accounts、booking、content、media、audit-ops | 由 `prisma.config.ts` 指定 schema 目錄 |
| PostgreSQL 主機 port | 5432 | 開發用 55432，測試用 55433，都只綁 127.0.0.1 | 本機 5432 已被其他 PostgreSQL 占用（`compose.yaml` 註解） |
| lockfile | 單一根 `package-lock.json` | 用 npm 11（`npx npm@11`）產生，最後一輪移除 tsx 時也用 npm 11 更新；主控筆記記錄 npm 10 可以執行 `npm ci` | npm 10 全新解析相依時有 bug（主控筆記）。驗收期間還沒實測 `npm ci`（§2 #1） |
| NestJS 主版 | 相容的 Nest 核心主版 | Nest 11（11.2.12） | 主控決定；驗收資料中沒有記錄理由 |
| Prisma 主版 | Prisma 7.x，不用預覽主版 | 7.10.1 | 依 plan §3 鎖定 7.x 穩定版，不用預覽主版。主控筆記記載當時 Prisma 的 latest tag 為 8 RC，驗收期間沒有重新查證 |

### 8.2 規格以外新增的套件

| 套件 | 版本 | 用途 |
| --- | --- | --- |
| express | 5.3.0 | web 的正式伺服器（`apps/web/server.ts`），搭配 `@react-router/express` 提供 SSR |
| http-proxy-middleware | 3.0.11 | web 伺服器把 `/api`、`/media` 代理到 API（`apps/web/server-support.ts`） |
| compression | 1.8.2 | web 伺服器的回應壓縮（`apps/web/server.ts`） |
| @nestjs/throttler | 6.8.0 | 登入與公開表單限流（`apps/api/src/modules/auth/rate-limit.ts`、`guards/rate-limit.guard.ts`） |
| concurrently | 10.1.0 | 根目錄 `npm run dev`、`npm start` 同時啟動 api 與 web |
| unplugin-swc | 2.0.0 | Vitest 以 SWC 轉譯並保留 Nest 裝飾器 metadata（`apps/api/vitest.config.mts`、`vitest.integration.config.mts`），符合 plan §3「測試轉譯保留裝飾器行為」 |
| @swc-node/register、@swc/core | 1.12.1、1.16.30 | 直接執行含裝飾器的 TypeScript：api 的 dev、`db:seed`、`admin:bootstrap` 等 CLI，以及 Prisma seed |

`apps/api` 的 devDependencies 原本還有 tsx 4.23.15，但 repo 內找不到使用處。main 在最後一輪之前（20:25）用 npm 11 移除，main 回報 lockfile 只少了 110 行。doc-verify 確認 `apps/api/package.json`、`package-lock.json` 與 `node_modules` 都已沒有 tsx，之後的〔MAIN-FINAL〕全部指令都在移除後執行。

### 8.3 最後採用的主要依賴版本

版本取自 `package-lock.json`。spec-plan 整理了 42 個主要套件（`<scratchpad>/qa/spec-plan/dep-versions.txt`），doc-verify 於 2026-12-09 19:45 逐一對照 lockfile，42 個全部相符；移除 tsx 後，20:55 對照更新過的 lockfile，42 個仍全部相符。

| 類別 | 套件與版本 |
| --- | --- |
| 前端 | react 19.3.1、react-dom 19.3.1、react-router 7.18.7、@react-router/dev 7.18.7、@react-router/node 7.18.7、@react-router/express 7.18.7、vite 8.4.2、tailwindcss 4.3.5、@tanstack/react-query 5.108.7、@tiptap/react 3.35.2、@tiptap/core 3.35.2、lucide-react 1.89.0 |
| API 型別與客戶端 | openapi-fetch 0.17.0、openapi-typescript 7.13.0、typescript 5.9.3 |
| 後端 | @nestjs/core 11.2.12、@nestjs/common 11.2.12、@nestjs/platform-express 11.2.12、@nestjs/swagger 11.4.8、@nestjs/config 4.0.4、@nestjs/throttler 6.8.0、class-validator 0.15.1、express 5.3.0、express-session 1.19.0、connect-pg-simple 10.0.0、argon2 0.45.2、nodemailer 10.6.4、sharp 0.35.6 |
| 資料 | prisma 7.10.1、@prisma/client 7.10.1、@prisma/adapter-pg 7.10.1、pg 8.23.1 |
| 伺服器與執行工具 | http-proxy-middleware 3.0.11、compression 1.8.2、concurrently 10.1.0、unplugin-swc 2.0.0、@swc-node/register 1.12.1、@swc/core 1.16.30 |
| 測試與檢查 | vitest 4.1.12、supertest 7.3.2、@playwright/test 1.65.2、eslint 9.39.5 |
