# 私人預覽站

[登入後台](https://nantiangong-preview.nantiangong-tw.workers.dev/admin)　·　[瀏覽網站](https://nantiangong-preview.nantiangong-tw.workers.dev/)　·　[搬遷清單](cloudflare-todo.md)

## 給編輯者

1. 用已加入名單的信箱通過 Cloudflare Access 驗證。私人預覽站不使用舊後台的密碼。
2. 在「網站內容」選擇要編輯的頁面。輸入後等待自動儲存完成。需要保留一份可回看的版本時，按「儲存」。
3. 選擇圖片或上傳新照片。上傳時瀏覽器會先把照片縮成長邊 400、960、1600 和 2400 像素四種尺寸，預覽站只保存這四張，請自行保留原檔。
4. 按「預覽草稿」，切換手機和桌面版確認顯示結果。確認沒問題就按「發布」，或改好幾項後到頂端的「發布變更」一次發布。發布只會影響私人預覽站。
5. 操作完畢後按「登出」。若信箱驗證到期，先保留尚未存入的文字，重新登入並核對草稿。

私人預覽站以 2026-12-13 的備份為起點。預約功能只供名單內的人測試，民眾無法開啟預覽站，請勿把預覽站的預約當成正式申請。雲端和 ngrok 不會互相同步，切換前請勿兩邊都編輯同一篇文章。正式網域仍由原 DNS 管理。

## 帳號與發布

1. 後台只有一種身分「管理員」，每個人都能編輯、發布和管理帳號。在[管理員帳號](https://nantiangong-preview.nantiangong-tw.workers.dev/admin/users)若看到標示「一般管理員（不能發布）」的舊帳號，按該列的「改為管理員」，再請對方重新整理畫面。自己的啟用狀態需由另一位管理員調整。
2. 在內容編輯頁按「發布」，或到「發布變更」勾選要上線的項目一次發布。清單會列出每一項改了什麼，有問題的項目不會勾選並寫出缺什麼。發布、排序、下架及封存只會影響私人預覽站。只能永久刪除從未發布且沒有被引用的多筆型內容。
3. 照片沒有被草稿或任何版本使用時才可移到回收桶。回收後可還原，也可永久刪除雲端縮圖。預覽站沒有本機原檔。
4. 在[操作紀錄](https://nantiangong-preview.nantiangong-tw.workers.dev/admin/audit)查詢帳號、內容、圖片與預約操作。首次設定兩位管理員的紀錄會顯示由系統執行。

## 預約測試

1. 在「服務預約設定」打開要測試的服務的「開放線上預約」。服務的內容必須已發布。
2. 在「時段設定」建立時段並勾選接受的服務，或用「複製到其他日期」複製既有時段。時段不可重疊，名額至少 1。
3. 到網站的「線上預約」頁選服務、時段並送出，再到「預約管理」確認、取消、不受理或改期。取消與不受理需填原因，改期後回到待確認。
4. 預約的開放日期依「網站資訊與 SEO」的預約窗口設定（預設明天起 30 天）。匯出 CSV 限管理員。
5. 預覽站的預約不會寄送通知，也不會與本機或正式站同步。測試資料請用虛構的姓名與電話。

## 存取設定

- 登入保護必須覆蓋整個 `nantiangong-preview.nantiangong-tw.workers.dev`，包括靜態檔、API、草稿及圖片。停用版本預覽網址。沒有有效身分時，Access 會導向驗證頁，Worker 自身的檢查則回 403。
- 在 Cloudflare Zero Trust 的 Access applications 確認預覽站的 Allow 規則只列出指定 Email。啟用 One-time PIN。Worker 的 `ACCESS_TEAM` 為團隊網域第一段，`ACCESS_AUD` 為此應用程式的 Audience 標籤。兩者缺一就拒絕存取。不要將 session cookie、登入連結或使用者名單寫入 Git。
- 伺服器驗證 Access JWT 簽章、簽發者、應用程式和有效期限，再查 D1 的 `editors` 表。需有對應 Email 且 `enabled=1`。每次請求都檢查角色。畫面上的「管理員」是 `SUPERVISOR`。新增編輯者時請寫入 `role='SUPERVISOR'`；欄位預設仍是舊的 `ADMIN`（一般管理員，不能發布），漏寫時到「管理員帳號」按「改為管理員」。撤權時停用 D1 帳號並移除 Access 許可。
- 雲端實測時以無痕視窗確認入口被攔截。測試者需完成 Email 驗證並實測新增一篇測試草稿、上傳照片、預覽、重整、登出與再登入。不要把驗證碼交給他人。

## 推送程式碼後如何更新預覽站

- GitHub 預設分支為 `main`，保留舊版 GitHub Pages 網站。日常開發與修正都在 `develop` 進行。首次下載後執行 `git switch develop`，再開始修改。
- 推送到 `develop` 後，到 [GitHub Actions](https://github.com/kailun1103/nantiangong/actions) 查看執行結果。程式檢查、整合測試與瀏覽器測試都成功，才會更新私人預覽站。Pull Request 和手動執行這個流程只跑測試。
- 部署會取回本次測過的 Worker 和靜態檔，核對分支最新提交與部署目標。部署前後都會檢查匿名訪客是否導向 Cloudflare Access。部署後檢查失敗時，先核對線上版本和登入保護。工作失敗不等於版本已自動還原。
- GitHub 的 `cloudflare-preview` 環境只允許這個開發分支。環境變數為 `CLOUDFLARE_ACCOUNT_ID`，環境金鑰為 `CLOUDFLARE_API_TOKEN`。建立 [Cloudflare 帳號金鑰](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/)時只給 `nantiangong-preview` 的 Editor 權限。請在到期前換新，直接在 GitHub 更新，不要傳截圖或提交到 Git。
- 發布文章、上傳照片和預約操作會直接寫入預覽站資料庫，不需要推送程式碼。部署不會執行 D1 遷移、匯入、清空資料或設定正式網域。若程式需要新欄位，請先備份並套用向下相容的遷移，再推送程式碼。

## 維護

根目錄執行以下指令。原有 `npm run dev` 與 `npm start` 使用本機 NestJS／PostgreSQL，預覽站有獨立的建置目錄和 D1。

| 指令 | 用途 |
| --- | --- |
| `npm run cf:check` | 檢查 Worker API 的 TypeScript 型別 |
| `npm run cf:access` | 以目前的 Wrangler 帳號核對預覽站 Access 應用程式、白名單與登入方式。首次設定或更換 Access 應用程式後執行 `npm run cf:access -- --apply` 寫入驗證設定 |
| `npm run cf:build` | 建置 React SSR 和 Worker，僅 dry run，不更新遠端 |
| `npm run cf:test` | 重新建置，在 Miniflare 與 Chromium 測試私人站，不使用線上資料庫 |
| `node cloudflare/seed.mjs` | 只在記憶體驗證範例資料的 SQL 與關聯 |
| `npm run cf:backup` | 匯出遠端 D1，在記憶體還原並逐張核對 SHA-256。匯出時可能短暫影響查詢，請選擇無人編輯的時間 |
| `node cloudflare/large-images.mjs` | 為從原站搬來的照片補上 1600／2400 像素的大圖。需設定 `CF_BACKUP_PATH` 指向原站備份資料夾，並先執行 `npm run cf:backup`。不加參數時只用最新的雲端匯出試跑並逐張核對；確認後加 `--remote` 寫入，寫入前後都會比對雲端與試跑結果。已有大圖的照片會略過 |

首次測試前需安裝依賴與 Chromium，執行 `npm ci`、`npm run db:generate`、`npx playwright install chromium`。更新程式前先跑上述型別與測試，再確認 Wrangler 所登入的帳號。以 `npx wrangler d1 migrations apply nantiangong-preview --remote -c cloudflare/wrangler.jsonc` 套用未執行的 migration。使用 `npx wrangler deploy --keep-vars -c cloudflare/wrangler.jsonc` 保留既有 Access 設定。部署後再驗證匿名與授權路徑。不要把正式網域指向這個 Worker。

## 備份和搬遷

- 原站的備份在 Windows 的 `%LOCALAPPDATA%\nantiangong\backups\before-cloudflare-28b8756`。使用原站還原指令時須先將 `BACKUP_ROOT` 設為上述父資料夾。僅在獨立資料庫、獨立媒體目錄演練還原。
- 只在本機環境設定 `CF_DRILL_URL` 指向 `127.0.0.1:55433/cf_drill_…` 的 PostgreSQL 測試副本，`CF_BACKUP_PATH` 指向含 manifest.json 的備份資料夾。使用 `node cloudflare/seed.mjs --backup-copy` 測試轉換，並用 `npm run cf:test` 驗證此副本。完成後清除這兩個環境變數。
- 初次匯入才加 `--remote`。程式會確認指定的 D1 沒有內容。已匯入的站台請勿重跑初始化，先另外備份兩邊並比對異動。
- 雲端備份位於 `%LOCALAPPDATA%\nantiangong\d1-backups`。只有出現 `verified.json` 且雜湊與 `preview.sql` 一致的版本才算已驗證。檔案含編輯者資訊，須限制存取。要復原時，先將該 SQL 匯入獨立空白資料庫，核對筆數、圖文與授權名單，再決定是否切換綁定。
- 備份含預約個資，最多保留 90 天。每次執行 `npm run cf:backup` 會順便刪除 `d1-backups` 內超過 90 天的備份；若之後不再執行，請自行刪除。`backups` 內的原站備份也含個資，不會自動刪除，確認不再需要後請手動刪除。
- 保存滿三年的預約個資由 Cron Trigger 每天台北時間 03:00 清除（`wrangler.jsonc` 的 `triggers`）。**部署含此功能的版本前，必須先套用 migration `0008_appointment_erasure.sql`**。
- `0009_service_optional_sections.sql` 替舊服務補上日期表與項目格子的空值，在含此功能的版本部署後再套用（舊版後台不認得這兩個欄位，會擋下服務的發布）。
- 目前採手動備份。預覽站資料成為主要版本前，還需要安排定期備份、處理兩邊的資料差異，並確認原檔另有留存。
