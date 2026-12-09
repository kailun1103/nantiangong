# 給 Claude 的完整實作指示

本次任務：依已確認規格，完成南天宮道士壇・禾光道室的本機全端網站。交付包含官網、預約、完整管理後台、CMS、帳號、媒體、備份與測試。

請先完整閱讀：

1. [implementation-plan.md](implementation-plan.md)：技術、資料表、API、目錄、交易與階段。
2. [admin-spec.md](admin-spec.md)：所有管理功能、角色、欄位、操作與驗收 ID。
3. 本檔：執行順序與交付規則。

**三份文件合起來就是本次完整範圍。不能只完成預約或通用 CRUD 後台就結案。**

## 1. 開始前確認

- 讀取工作區適用的 AGENTS.md 與現有設定，檢查 git status，保護使用者已修改檔案。
- 目前 src 是純前端；這些文件是新架構規格，不是已完成程式。
- 前置工作已有 61 張照片在 assets/source/photos，來源與 SHA-256 在 assets/photo-index.csv；.gitignore 已忽略來源素材。
- 五個 ZIP、其中影片與根目錄 MOV 保留，不移除或提交到 Git。原始圖片、runtime storage、備份、.env 與憑證加入適當忽略，網站使用的受控資產另行管理。
- 最後確認的方向是 React Router SSR＋資料庫 CMS；早期的全站預渲染、內容只改程式碼、僅預約後台已被取代。
- 實作目標為本機完整可用。Cloudflare 是後續偏好，不是本次部署任務；正式 SMTP、影片、CI/CD 也延後。

## 2. 必須遵守的架構

- 同一 Git 倉庫，npm workspaces，單一根 package-lock.json。
- apps/web：React、TypeScript、Vite、Tailwind、React Router 7 Framework Mode SSR，包含 /admin。
- 前端保留 pages、components、hooks、data、lib，不新增 features 架構，不更換 Next.js。
- apps/api：NestJS、TypeScript、Express adapter、PostgreSQL、Prisma 7。
- packages/contracts：Nest OpenAPI 產生的規格及 openapi-typescript 型別；前端以 openapi-fetch 呼叫。
- TanStack Query 處理預約／後台遠端狀態；公開 SSR 內容用 route loader，畫面狀態用 React hooks。
- Tiptap 提供受控長文編輯，Sharp 處理媒體；Node.js 24 LTS。
- PostgreSQL、Mailpit 使用 Docker Compose；web／API 本機執行。正式 build 後也有可啟動的 SSR 與同源代理。
- 使用 apps/web 的 appDirectory=src 設定對應現有風格；route module 可直接放 pages，避免無意義重複包裝。
- 依穩定相容版本鎖定依賴。Prisma 不透過 latest 隱式換預覽主版，所有相關套件相容；Nest 測試的轉譯需支援裝飾器 metadata。

## 3. 實作順序

依總報告 M1～M8 推進，每階段保留可啟動狀態：

1. 建立 workspaces、環境與 Compose，搬移既有前端，完成 SSR shell 及深層網址。
2. 建立 migrations、Prisma、可重入 seed、首位主管 bootstrap、Session、權限、Mailpit 邀請及重設流程。
3. 完成真實預約 API、時段、共同名額、冪等、改期交易與前後台流程。
4. 完成型別化內容模型、草稿、版本、送審、預覽、主管發布、下架、封存及還原 API。
5. 完成原素材匯入、Sharp 衍生圖、媒體引用、原檔權限、回收桶與選圖介面。
6. 完成所有內容表單、Tiptap、排序、官網資料遷移及 SSR／SEO。
7. 補齊總覽、帳號完整介面、紀錄、匯出、備份還原、手機與錯誤處理。
8. 跑單元、真 DB 整合、E2E 與正式模式驗收，更新 README 與 verification.md。

資料模型、API 與 UI 必須同步整合；每階段可以合理交錯，不把後端、前端與管理功能長期留成互不相通的雛形。

## 4. 不可漏掉的規則

### 預約

- 一筆一位，家人可共用電話；姓名／電話必填，LINE ID／備註選填。
- 待確認先占名額，人工確認才成立，超過 24 小時只提醒，不自動失效。
- 同時段不同服務共用容量；特殊服務只使用宮方指定時段。
- 明天起 30 天是初版窗口，所有判斷以 Asia/Taipei 為準；窗口由主管設定。
- 在 PostgreSQL 交易中鎖時段，再檢查與計數。任何名額變更走同一協定。
- 改期鎖新舊時段，失敗保留原狀；終態不直接復活。
- 同一次提交的 Idempotency-Key 必須真正生效，不能只靠 disabled 按鈕。
- 公開 reference 是申請編號，不是登入憑證，不提供憑編號取得私人資料的端點。

### 內容

- 完整管理首頁、活動、服務、沿革、神明／護法、道長、聯絡與 SEO。
- 使用固定版型與結構化表單，長文使用受控 Tiptap JSON；不接受任意 HTML／JS。
- 工作草稿、不可變版本、目前公開 pointer 分開；autosave／預覽不洩漏到官網。
- 一般管理員編輯／送審，主管發布／下架／還原／帳號管理。
- expectedVersion 防覆蓋，狀態變更也要令舊畫面失效。
- 排序發布只調整公開版本的順序，不順便發布其他未審文字。
- 發布後不靠重新 build 才更新官網，匿名 SSR HTML 與 meta 必須是已發布資料。
- 保留原 slug；共同電話、宮名、LINE、主神等由單一來源衍生。
- 原本未審神明介紹只存草稿；示範活動不當正式公告，未知照片不猜神明身分。

### 帳號、媒體與維護

- 登入使用 PostgreSQL Session store；HttpOnly Cookie、CSRF、角色 Guard、限流、即時撤銷與最後主管保護。
- Token 一次性、有期限、hash 保存；密碼使用 Argon2id，沒有硬編碼主管密碼。
- 所有邀請／重設信在 Mailpit 可測，SMTP 失敗可重試且不假報成功。
- 61 張來源圖的匯入可重跑、逐檔驗證；正式官網使用衍生圖，不直接載入大原圖。
- 圖片焦點是內容使用參數，發布前不影響其他公開用途；被草稿或版本引用的圖片不可刪。
- 原檔與草稿圖需授權；公開圖依目前公開引用供應。
- 備份包含 DB＋媒體＋manifest，還原在獨立環境實測，撤銷舊登入與憑證。

## 5. 介面完成標準

每個模組依 admin-spec.md 完成列表、詳細、編輯、允許的狀態操作、角色檢查與 audit。

- 所有按鈕與連結有實際行為；資料重新整理後仍正確。
- loading、empty、validation、network error、expired login、forbidden、edit conflict 都有可操作畫面。
- 失敗保留輸入，成功刷新正確資料，避免切換帳號後殘留私人快取。
- 桌面與手機可完成主要工作；鍵盤、焦點、對話框與錯誤提示有效。
- 官網維持現有視覺，不因遷移重做整個美術方向。
- 未知正式資料可有洽詢提示或清楚標記的本機展示內容，功能本身不能用 mock 成功取代。

## 6. 必須執行的驗證

依總報告提供根指令，至少實際跑：

```text
npm run lint
npm run typecheck
npm run contracts:check
npm test
npm run test:integration
npm run test:e2e
npm run build
npm start
```

另外實際驗證全新初始化、主管邀請／重設、61 張素材匯入與備份還原。API 的容量、狀態及鎖定測試使用真實 PostgreSQL，不能用 SQLite 或 mock 計數代替。

依 admin-spec.md 的 D／B／S／C／H／E／V／T／W／M／A／O／U 驗收 ID 建立完整對照；對每項記錄自動測試檔案或可重現人工步驟。瀏覽器測試至少包含：

- 民眾預約→主管確認／取消→名額更新。
- 管理員編輯草稿→送審→主管預覽／發布→匿名官網 SSR 更新。
- 邀請、重設密碼、角色阻擋、停用後舊登入失效。
- 媒體上傳／選圖／焦點、引用刪除限制與手機操作。

測試與正式資料庫／storage 隔離；清理前確認目標。不要把未執行、跳過或只有程式編譯的項目記為驗收通過。

## 7. 執行與溝通

使用目前文件自行解決一般實作細節，不反覆詢問已確認的技術選項。需要更動已選架構、加入付費服務、上雲、操作正式資料或進行不可逆行為時，再說明具體影響並確認。

缺少宮方正式文字、政策或圖片身分時，保留待確認值並讓後台可編輯；其他可獨立的實作繼續完成。新增相依套件或細節調整應記錄理由，不藉此換掉既定技術棧。

在 Windows 使用可跨平台的 Node scripts 與 npm 指令；保護中文檔名與來源素材。沿用兩格縮排、單引號、不加分號、英文命名、繁體中文註解及 strict 型別。產生碼不手改，API 不依賴自己產生的 contracts，避免循環建置。

不自行推送遠端、部署、購買服務、改 CI/CD、啟用正式寄信或重整使用者素材。現有 GitHub Pages workflow 是舊 SPA 流程，保留並記錄其狀態，不能宣稱它已能部署新 SSR 全端。

## 8. 最終交付

完成後提供：

1. 實際完成的模組與檔案位置，以及相對規格的必要調整。
2. README 的安裝、初始化、主管 bootstrap、啟動、Mailpit、素材、測試及備份還原步驟。
3. docs/verification.md：全部驗收 ID、環境與實際命令、結果、必要截圖／測試報告位置及尚待宮方確認內容。
4. 最後採用的依賴版本與 lockfile，.env.example、migrations、seed、contracts 產生碼。
5. 能在本機正式 build 後運作的整套系統；資料、媒體、內容版本與帳號流程可保存及恢復。

這份任務的結案標準是三份規格的範圍全部完成並驗證。未實作功能、只有外觀的管理頁、暫時 mock 與關鍵 TODO 必須繼續處理，不能改稱未來擴充來結案。明確延後的雲端、影片、正式 SMTP、CI/CD 與宮方待確認資料，獨立列出即可。
