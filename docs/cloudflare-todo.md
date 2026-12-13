# Cloudflare 搬遷待辦清單

第一個目標是讓編輯者在你的電腦關機後，仍能登入、存稿、上傳圖片和預覽。只開放給指定人員，主網域和 www 維持原狀。完成第 5 階段就能停止日常使用 ngrok。

[私人後台](https://nantiangong-preview.nantiangong-tw.workers.dev/admin) 使用 Cloudflare Access。勾選表示已完成該項所列驗證。預覽資料與本機互相獨立。詳見[操作說明](cloudflare-preview.md)。

## 1. 保留現況，確認免費額度

- [x] 01　在 `feat/fullstack-rebuild` 保存 `28b8756`，開 `feat/cloudflare-preview` 分支。未納入四個臨時 WebKit 探測檔。
- [x] 02　備份 `before-cloudflare-28b8756` 存在 `%LOCALAPPDATA%\nantiangong\backups`。在獨立的 `cf_drill_28b8756` 及媒體目錄還原，316 個備份檔案校驗成功。
- [x] 03　原站有 2 位主管、28 筆內容、52 個版本、63 張照片及 0 筆預約。預覽站另行設定兩個指定帳號為主管，未複製原站帳密及登入連結。
- [x] 04　不開通 R2 或付費服務。在 D1 儲存 126 張縮圖（共 7,614,092 bytes）。本機留存原檔，預覽站新上傳照片僅存長邊 400／960 像素的縮圖。

## 2. 先把私人入口鎖好

- [x] 05　使用 `nantiangong-preview.nantiangong-tw.workers.dev`，正式域名 `nantiangong.tw`、www 和 PUMO 的 DNS 不變。
- [ ]  06　先用 Cloudflare Access 保護整個預覽子網域，只允許名單內的 Email 驗證通過。涵蓋首頁、/admin、/api 和 /media。
- [x] 07　建立私人 Worker 和免費 D1，停用版本預覽網址。包含靜態檔和圖片的每個請求都先驗證 Access 簽章與 D1 編輯名單。設定缺失就拒絕存取。
- [ ] 08　雲端已驗證匿名請求不能存取首頁、後台、API、靜態資源或縮圖。待驗收指定帳號可登入、名單外帳號無法登入。

## 3. 先試做一次完整編輯流程

- [x] 09　原有 React 網站在本機 Workers 模擬器執行，保留 `/api/v1`、`/media`、草稿預覽和原有編輯畫面。
- [ ] 10　用 Access 實際登入及登出。模擬器已驗證錯誤簽章、逾期、其他應用程式、未授權和停權帳號無法使用。
- [x] 11　在模擬 D1 確認自動儲存、重整、版本衝突、七種草稿與已發布版本隔離。
- [x] 12　Chromium 在模擬環境實測上傳、讀回縮圖與插入文章預覽。測試者後續以手機驗收。
- [ ]  13　在雲端實測登入、頁面顯示、存稿、圖片處理是否符合 Workers 免費版的運算限制。若超限，先調整做法或確認費用，再決定是否全面搬遷。

## 4. 搬完整的編輯功能，試搬資料

- [x] 14　一般管理員可編輯、送審與預覽。主管可在私人站發布、下架、封存、還原版本、回收圖片、調整其他帳號及查閱操作紀錄。已在模擬器驗證主管與一般管理員的權限。
- [x] 15　完成備份副本轉換工具，保留內容 ID、版本 ID、版本作者、時間與圖片引用。未遷移舊操作紀錄或登入資訊。
- [x] 16　從還原副本試搬 28 筆內容、52 個版本、63 筆媒體、126 張縮圖。核對筆數、SHA-256 及資料關聯。
- [ ] 17　已用 `npm run cf:backup` 從遠端 D1 匯出 SQL、在記憶體 SQLite 還原及驗證縮圖。待設定定期備份。
- [ ]  18　請一位編輯者用測試資料在手機或另一台電腦操作。關閉本機網站與 ngrok，確認仍能登入、編輯、存稿、上傳及預覽。試搬環境不要開始正式編稿。

## 5. 切換編輯入口，停止使用 ngrok

- [ ]  19　約好暫停編輯的時間。請大家先存稿，關閉舊入口並做最後備份，避免兩邊同時有人修改。
- [ ]  20　用最後備份重新匯入乾淨的雲端資料庫和媒體空間，核對最新草稿、圖片、帳號權限及資料筆數。若核對失敗，先恢復舊入口，暫緩切換。
- [ ]  21　電腦關機後，請編輯者用私人網址新增一篇草稿並上傳圖片，重新登入確認仍在。再用未授權帳號確認無法讀取。
- [ ]  22　通知大家只用新的私人網址。保留舊資料供核對，停止舊站寫入。若切換後需退回舊站，先保存並核對雲端新增內容。

## 6. 補齊全站功能，正式公開另行決定

- [ ]  23　完成預約、時段、改期、取消、匯出及通知。測試兩人同時搶最後一個名額時只有一人成功。
- [ ]  24　依登入方式完成帳號邀請、停用、撤銷存取及必要的寄信流程。驗證停權後無法再操作，並確認寄信服務的費用。
- [ ]  25　設定 GitHub Actions，只讓 `feat/cloudflare-preview` 通過全部測試後更新私人預覽站。首次成功部署後比對文章、圖片與主管人數。預覽站未開放實際預約。
- [ ]  26　另建正式站專用的資料庫、媒體空間和金鑰。只搬核准的資料，排除測試預約及未核准的草稿，驗證公開頁面不會讀到私人內容。
- [ ]  27　等站主決定正式公開後，再綁定主網域。保留預覽站和正式後台的存取限制，確認民眾可以瀏覽公開頁面及預約。

## 官方文件

免費額度及費用以 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[D1 限制](https://developers.cloudflare.com/d1/platform/limits/)為準。

設定私人入口時可參考 [Access 存取規則](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)、[Workers 預設網址](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)、[版本預覽網址](https://developers.cloudflare.com/workers/configuration/previews/)。
