/* eslint-disable */
// 此檔由 npm run contracts:generate 以 openapi-typescript 從 openapi.json 產生，請勿手動修改
export interface paths {
    "/api/v1/admin/appointments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 預約列表（日期區間、狀態、服務、關鍵字、等待逾 24 小時、排序、分頁） */
        get: operations["adminAppointmentsList"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/appointments/export.csv": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 依目前篩選匯出 CSV（限管理員）
         * @description 使用與列表相同的篩選與排序（忽略分頁）；最多 5000 筆，超過回 400 VALIDATION_ERROR。UTF-8（含 BOM）、CRLF。
         */
        get: operations["adminAppointmentsExportCsv"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/appointments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 預約詳細 */
        get: operations["adminAppointmentsGet"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/appointments/{id}/erase": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 刪除個人資料（限管理員，無法復原）
         * @description 清除姓名、電話、LINE ID、備註與操作原因，保留服務、時間與狀態供統計。待確認或已確認的預約回 409 INVALID_TRANSITION，需先取消、不受理或完成。
         */
        patch: operations["adminAppointmentsErase"];
        trace?: never;
    };
    "/api/v1/admin/appointments/{id}/logs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 預約操作紀錄（時間軸，依時間由舊到新） */
        get: operations["adminAppointmentsLogs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/appointments/{id}/notes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 更新內部備註 */
        patch: operations["adminAppointmentsUpdateNotes"];
        trace?: never;
    };
    "/api/v1/admin/appointments/{id}/reschedule": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 改期（重新選服務與時段，改期後待確認）
         * @description 新時段額滿回 409 SLOT_FULL、關閉／已開始／不提供此服務回 409 SLOT_CLOSED、換成未開放的服務回 409 SERVICE_UNAVAILABLE；失敗時原預約不變。
         */
        patch: operations["adminAppointmentsReschedule"];
        trace?: never;
    };
    "/api/v1/admin/appointments/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 變更狀態（確認、不受理、取消、完成）
         * @description 需 expectedVersion（不符回 409 EDIT_CONFLICT）；不允許的轉換回 409 INVALID_TRANSITION；取消／不受理需原因（400 fieldErrors.reason）。
         */
        patch: operations["adminAppointmentsUpdateStatus"];
        trace?: never;
    };
    "/api/v1/admin/audit-logs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查詢操作紀錄（含預約時間軸），依類型、對象、操作者、台北日期篩選 */
        get: operations["auditQueryList"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/audit-logs/actors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 可篩選的操作者（出現在可見紀錄中的帳號） */
        get: operations["auditQueryActors"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/booking-services": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 預約服務設定列表（含未發布、停用、封存的服務） */
        get: operations["bookingServicesList"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/booking-services/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 單一預約服務設定 */
        get: operations["bookingServicesGet"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 修改預約政策（預約開關、特殊日期）
         * @description 與內容草稿／發布分開；需 expectedVersion，版本不符回 409 EDIT_CONFLICT。關閉預約只停止新申請，不影響既有預約。
         */
        patch: operations["bookingServicesUpdate"];
        trace?: never;
    };
    "/api/v1/admin/content/{kind}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 內容列表（篩選名稱、公開狀態、未發布變更、待審、封存；含最後編輯者） */
        get: operations["contentAdminList"];
        put?: never;
        /** 新增內容（草稿、未發布）；SERVICE 同時建立預約關閉的 booking service。單筆種類不可新增 */
        post: operations["contentAdminCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/publish-order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 管理員發布排序：只複製目前公開 payload 改順序，不發布其他未審草稿；草稿順序同步更新並保留其他編輯 */
        post: operations["contentAdminPublishOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 內容詳細：工作草稿、目前公開版本、送審狀態 */
        get: operations["contentAdminDetail"];
        put?: never;
        post?: never;
        /**
         * 管理員永久刪除從未發布過的多筆內容（連同草稿版本與引用紀錄）
         * @description 只限從未發布過（firstPublishedAt 為 null）的 SERVICE／EVENT／DEITY／PRIEST；發布過的請用下架或封存。單筆種類或發布過回 409 INVALID_TRANSITION；仍被其他內容的目前草稿或公開版本引用回 409 CONTENT_IN_USE（附 error.references）；SERVICE 已有預約時段或預約紀錄回 409 INVALID_TRANSITION；expectedVersion 不一致回 409 EDIT_CONFLICT。
         */
        delete: operations["contentAdminRemove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 管理員封存（同時下架）；單筆種類不可封存 */
        post: operations["contentAdminArchive"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 儲存工作草稿（expectedVersion＋型別化 payload）；checkpoint=true 另建立版本。不影響公開內容 */
        put: operations["contentAdminSaveDraft"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/duplicate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 複製為新草稿（不沿用 slug 與公開狀態）；單筆種類不可複製 */
        post: operations["contentAdminDuplicate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/impact": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 下架／封存前的影響：目前公開引用來源與 SERVICE 的未來有效預約數 */
        get: operations["contentAdminImpact"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 預覽：以草稿（或指定版本）組成與公開 API 相同形狀的資料；需登入、no-store、noindex */
        get: operations["contentAdminPreviewEntry"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 管理員發布指定 expectedVersion 的草稿；未變更時回 UNCHANGED（已是目前版本） */
        post: operations["contentAdminPublish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/publish-check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 發布前檢查（必填缺漏、媒體未完成、失效引用、錯誤連結）；不改任何資料 */
        get: operations["contentAdminPublishCheck"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 管理員將指定版本還原為新工作草稿；不改公開內容，需重新發布 */
        post: operations["contentAdminRestore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/revisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 保留的版本（新到舊） */
        get: operations["contentAdminRevisions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/revisions/{revisionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 單一版本快照（比對差異用） */
        get: operations["contentAdminRevision"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 送審目前草稿版本；之後編輯、還原或發布會清除送審（review 變為 null） */
        post: operations["contentAdminSubmit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/unarchive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 管理員解除封存，回到未發布的草稿，不直接公開 */
        post: operations["contentAdminUnarchive"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/content/{kind}/{id}/unpublish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 管理員下架（填原因），保留版本；仍被公開內容引用時回 CONTENT_IN_USE。單筆種類不可下架 */
        post: operations["contentAdminUnpublish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/dashboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 後台工作總覽（預約與內容摘要）
         * @description 預約與內容兩區分別查詢；單區失敗時該區 data 為 null、error 有值，整體仍回 200。
         */
        get: operations["dashboardGet"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/internal-schedules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 內部行程列表（與日期區間有交集的行程，依開始時間排序，不分頁） */
        get: operations["internalSchedulesList"];
        put?: never;
        /**
         * 新增內部行程
         * @description 整天或指定起訖時間；指定時間時起訖必填且結束晚於開始（400 fieldErrors.startTime／endTime）。可以建立在既有時段上。
         */
        post: operations["internalSchedulesCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/internal-schedules/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 內部行程詳細 */
        get: operations["internalSchedulesGet"];
        put?: never;
        post?: never;
        /**
         * 刪除內部行程
         * @description 需 expectedVersion（不符回 409 EDIT_CONFLICT）。
         */
        delete: operations["internalSchedulesRemove"];
        options?: never;
        head?: never;
        /**
         * 修改內部行程
         * @description 需 expectedVersion（不符回 409 EDIT_CONFLICT）。改為指定時間時需要起訖時間（本次送出，或原本就是指定時間）。
         */
        patch: operations["internalSchedulesUpdate"];
        trace?: never;
    };
    "/api/v1/admin/maintenance/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 最近的備份、還原與媒體匯入結果（限管理員） */
        get: operations["maintenanceRunsList"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/media": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 媒體庫列表（搜尋、分類、標籤、狀態、使用中／未引用、回收桶） */
        get: operations["adminMediaList"];
        put?: never;
        /**
         * 上傳一張圖片（multipart，欄位 file）
         * @description 只接受實際解碼為 JPEG、PNG、WebP 的圖片；超過大小或像素上限回 413，格式不符回 415，損壞回 400。相同檔案（SHA-256）已存在時回 200 與既有媒體（duplicate: true）；新建立回 201，處理失敗時 status 為 FAILED，可重試。
         */
        post: operations["adminMediaUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/media/facets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 篩選用的分類與標籤清單 */
        get: operations["adminMediaFacets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/media/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 媒體詳細 */
        get: operations["adminMediaDetail"];
        put?: never;
        post?: never;
        /**
         * 永久刪除（限管理員；須先移入回收桶）
         * @description 有引用回 409 MEDIA_IN_USE；備份或還原進行中回 409 MAINTENANCE_LOCKED；未在回收桶回 409 INVALID_TRANSITION。
         */
        delete: operations["adminMediaPurge"];
        options?: never;
        head?: never;
        /** 修改名稱、分類、標籤、預設替代文字與焦點（expectedVersion 防互蓋） */
        patch: operations["adminMediaUpdate"];
        trace?: never;
    };
    "/api/v1/admin/media/{id}/original": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 下載原檔（需登入） */
        get: operations["adminMediaOriginal"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/media/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 從回收桶還原（限管理員） */
        post: operations["adminMediaRestore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/media/{id}/retry": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 重新處理失敗或中斷的媒體 */
        post: operations["adminMediaRetry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/media/{id}/trash": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 移入回收桶（限管理員；有引用回 409 MEDIA_IN_USE） */
        post: operations["adminMediaTrash"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/media/{id}/usages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 使用位置：引用此媒體的內容草稿與版本 */
        get: operations["adminMediaUsages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/slots": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 後台時段列表（日期區間，依開始時間排序，不分頁） */
        get: operations["adminSlotsList"];
        put?: never;
        /**
         * 新增時段
         * @description 與既有時段重疊回 409 SLOT_OVERLAP（前後相接允許）；與內部行程重疊回 409 SLOT_BLOCKED（先檢查時段重疊）；服務不存在回 400 VALIDATION_ERROR。
         */
        post: operations["adminSlotsCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/slots/batch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 同一天建立多個時段（快速排一天）
         * @description dryRun=true 只預覽；false 時每一項各自建立（各自的交易），失敗的項目跳過並逐項回報。項目依開始時間排序：時間不正確或已過為 INVALID；與既有時段、內部行程或本次較早的項目重疊為 CONFLICT。服務不存在回 400 VALIDATION_ERROR（fieldErrors.serviceIds）。
         */
        post: operations["adminSlotsBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/slots/bulk-delete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 一次刪除多個時段
         * @description 每個時段各自判斷，不檢查版本；不存在（NOT_FOUND）或有預約紀錄（IN_USE）的時段略過並回報原因。
         */
        post: operations["adminSlotsBulkDelete"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/slots/copy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 將選定時段的設定複製到多個日期
         * @description dryRun=true 只預覽；false 時逐項建立，與既有時段或內部行程重疊的項目跳過並逐項回報。不複製預約。
         */
        post: operations["adminSlotsCopy"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/slots/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 時段詳細與目前使用情況（含有效預約） */
        get: operations["adminSlotsGet"];
        put?: never;
        post?: never;
        /**
         * 刪除時段
         * @description 只有從未有預約紀錄的時段可以刪除，否則回 409 SLOT_IN_USE（可以改為關閉）；需 expectedVersion（不符回 409 EDIT_CONFLICT）。
         */
        delete: operations["adminSlotsRemove"];
        options?: never;
        head?: never;
        /**
         * 修改時段（名額、開關、接受服務、內部說明、時間）
         * @description 需 expectedVersion（不符回 409 EDIT_CONFLICT）。已有預約紀錄時不可改時間（400 VALIDATION_ERROR，fieldErrors.startTime）；名額低於有效預約數（400，fieldErrors.capacity）；移除仍有有效預約的服務（400，fieldErrors.serviceIds，訊息列出預約編號）；時間重疊回 409 SLOT_OVERLAP；移到與內部行程重疊的時間回 409 SLOT_BLOCKED（只在時間有變動時檢查）。關閉時段不影響既有預約。
         */
        patch: operations["adminSlotsUpdate"];
        trace?: never;
    };
    "/api/v1/admin/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 帳號列表（篩選、分頁、邀請狀態與寄送結果） */
        get: operations["adminUsersList"];
        put?: never;
        /** 邀請管理員（省略 role 時為 SUPERVISOR 管理員；寄信失敗回 502，帳號仍保留為邀請中） */
        post: operations["adminUsersInvite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/users/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 單一帳號 */
        get: operations["adminUsersGet"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 修改顯示名稱／角色／狀態（角色或狀態變更會立即撤銷該帳號登入） */
        patch: operations["adminUsersUpdate"];
        trace?: never;
    };
    "/api/v1/admin/users/{id}/resend-invite": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 重新寄送邀請（舊連結失效；寄信失敗回 502） */
        post: operations["adminUsersResendInvite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/users/{id}/revoke-sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 撤銷該帳號所有登入 */
        post: operations["adminUsersRevokeSessions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/appointments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 公開：建立預約申請（待宮方確認）
         * @description 必須帶 Idempotency-Key（UUID）。網路重試沿用同一 key：相同內容回同一回執、不重複占名額；同 key 不同內容回 409 IDEMPOTENCY_CONFLICT。其他錯誤：400 VALIDATION_ERROR（fieldErrors）／BAD_REQUEST（缺 key）、409 SLOT_FULL、SLOT_CLOSED（時段關閉、不在窗口內、不提供此服務或不存在）、SERVICE_UNAVAILABLE（服務未發布或預約關閉）、429 RATE_LIMITED。
         */
        post: operations["publicAppointmentsCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/accept-invite": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 接受邀請並設定初始密碼（帳號改為啟用） */
        post: operations["accountAcceptInvite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/change-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 本人變更密碼（成功後所有登入失效，需重新登入） */
        post: operations["accountChangePassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/csrf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 取得綁定目前 session 的 CSRF token */
        get: operations["authGetCsrfToken"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/forgot-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 申請重設密碼（不論帳號是否存在都回相同訊息） */
        post: operations["accountForgotPassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 管理員登入（需 X-CSRF-Token） */
        post: operations["authLogin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登出目前裝置 */
        post: operations["authLogout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout-all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登出所有裝置（使所有既有 session 失效） */
        post: operations["authLogoutAll"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 目前登入的管理員 */
        get: operations["authMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 本人修改顯示名稱 */
        patch: operations["accountUpdateMe"];
        trace?: never;
    };
    "/api/v1/auth/reset-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 以重設連結設定新密碼（成功後所有登入失效） */
        post: operations["accountResetPassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 程序存活檢查 */
        get: operations["healthLive"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 可服務檢查（資料庫可用） */
        get: operations["healthReady"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/deities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 已發布神明，依分類（主祀、陪祀、護法）與順序 */
        get: operations["contentPublicDeities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 已發布活動，依台北現在時間分為即將舉行與已結束 */
        get: operations["contentPublicEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/events/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 已發布活動詳細 */
        get: operations["contentPublicEvent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/priests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 已發布道長，依順序 */
        get: operations["contentPublicPriests"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/services": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 已發布服務（依公開順序），含預約狀態 */
        get: operations["contentPublicServices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/services/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 已發布服務詳細 */
        get: operations["contentPublicService"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/site": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 官網共用資料：已發布的首頁、宮廟、網站資訊聚合（含衍生的完整地址、地圖連結、tel 連結、主祀神明） */
        get: operations["contentPublicSite"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/slots": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 公開：某服務在預約窗口內的時段與剩餘名額
         * @description 只回窗口內、尚未開始、接受該服務的時段；不含申請人資料。服務不存在回 404；未發布或預約關閉回 409 SERVICE_UNAVAILABLE。
         */
        get: operations["publicSlotsList"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AcceptInviteDto: {
            /** @description 邀請信件連結 #token= 後的值 */
            token: string;
            /** Format: password */
            newPassword: string;
        };
        AcceptedMessageDto: {
            /** @description 給使用者的中性說明，不透露帳號是否存在 */
            message: string;
        };
        ActionLinkDto: {
            label: string;
            /** @description 站內路徑（/ 開頭）、tel: 或 https 網址 */
            href: string;
        };
        /** @enum {string} */
        AdminRole: "SUPERVISOR" | "ADMIN";
        AdminSlotDetailDto: {
            /** Format: uuid */
            id: string;
            /**
             * Format: date
             * @description 台北日期（以開始時間為準）
             */
            date: string;
            /** @example 09:00 */
            startTime: string;
            /** @example 10:00 */
            endTime: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
            /** @description 所有接受的服務共用的名額 */
            capacity: number;
            /** @description 開放申請；關閉只停止新申請，既有預約保留 */
            isOpen: boolean;
            /** @description 內部說明（不公開） */
            internalNote: string | null;
            /** @description 接受的服務 */
            services: components["schemas"]["SlotServiceRefDto"][];
            /** @description 有效預約數（待確認＋已確認）；名額不可低於此數 */
            activeCount: number;
            /** @description 剩餘名額 */
            remaining: number;
            /** @description 此時段的全部預約數（含已取消等終態） */
            appointmentCount: number;
            /** @description 已有預約紀錄，起訖時間固定（請改用預約改期） */
            timeLocked: boolean;
            /** @description 可以刪除：從未有預約紀錄（沒有占用、也不曾是改期前後的時段）；否則只能關閉 */
            deletable: boolean;
            version: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 占用此時段的有效預約（含從較早時段開始、連續占用到此時段的預約）；移除服務前需先處理使用該服務的預約 */
            activeAppointments: components["schemas"]["SlotActiveAppointmentDto"][];
            /** @description 最後修改時段設定的管理員；沒有修改過時為建立者（含複製）；初始化資料建立的時段為 null */
            updatedBy: components["schemas"]["SlotActorDto"] | null;
        };
        AdminSlotDto: {
            /** Format: uuid */
            id: string;
            /**
             * Format: date
             * @description 台北日期（以開始時間為準）
             */
            date: string;
            /** @example 09:00 */
            startTime: string;
            /** @example 10:00 */
            endTime: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
            /** @description 所有接受的服務共用的名額 */
            capacity: number;
            /** @description 開放申請；關閉只停止新申請，既有預約保留 */
            isOpen: boolean;
            /** @description 內部說明（不公開） */
            internalNote: string | null;
            /** @description 接受的服務 */
            services: components["schemas"]["SlotServiceRefDto"][];
            /** @description 有效預約數（待確認＋已確認）；名額不可低於此數 */
            activeCount: number;
            /** @description 剩餘名額 */
            remaining: number;
            /** @description 此時段的全部預約數（含已取消等終態） */
            appointmentCount: number;
            /** @description 已有預約紀錄，起訖時間固定（請改用預約改期） */
            timeLocked: boolean;
            /** @description 可以刪除：從未有預約紀錄（沒有占用、也不曾是改期前後的時段）；否則只能關閉 */
            deletable: boolean;
            version: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        /** @enum {string} */
        AdminStatus: "INVITED" | "ACTIVE" | "DISABLED";
        AdminUserDto: {
            /** Format: uuid */
            id: string;
            /** Format: email */
            email: string;
            displayName: string;
            role: components["schemas"]["AdminRole"];
            status: components["schemas"]["AdminStatus"];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 邀請中帳號目前有效（未使用、未撤銷）的邀請；沒有時為 null，需重新寄送 */
            invitation: components["schemas"]["AdminUserInvitationDto"] | null;
        };
        AdminUserInvitationDto: {
            /**
             * Format: date-time
             * @description 邀請寄出（建立）時間
             */
            createdAt: string;
            /** Format: date-time */
            expiresAt: string;
            /** @description 是否已過期（過期需重新寄送） */
            expired: boolean;
            /** @description PENDING 寄送中、SENT 已寄出、FAILED 寄送失敗 */
            deliveryStatus: components["schemas"]["MailDeliveryStatus"];
            /** Format: date-time */
            deliveryAttemptedAt: string | null;
        };
        AppointmentActorDto: {
            /** Format: uuid */
            id: string;
            displayName: string;
        };
        AppointmentDetailDto: {
            /** Format: uuid */
            id: string;
            /** @description 預約編號 */
            reference: string;
            /** @description 服務對象姓名 */
            participantName: string;
            /** @description 正規化後的電話（只有數字，可直接 tel: 撥打） */
            phone: string;
            status: components["schemas"]["AppointmentStatus"];
            /** @description 目前服務 */
            service: components["schemas"]["AppointmentServiceRefDto"];
            /** @description 目前的第一個時段；預約時間為 slot.startsAt ～ endSlot.endsAt */
            slot: components["schemas"]["AppointmentSlotRefDto"];
            /** @description 目前的最後一個時段；只占一個時段時與 slot 相同 */
            endSlot: components["schemas"]["AppointmentSlotRefDto"];
            /** @description 占用的連續時段數 */
            slotCount: number;
            /** @description 建立時的服務名稱 */
            serviceNameSnapshot: string;
            /** @description 待確認且申請已超過 24 小時（不會自動失效） */
            waitingOverdue: boolean;
            /**
             * Format: date-time
             * @description 個人資料刪除時間（滿三年自動清除或管理員提前刪除）；有值時姓名為替代文字、電話為空字串，且不能再處理
             */
            erasedAt: string | null;
            /** @description 樂觀鎖版本；操作時帶 expectedVersion */
            version: number;
            /**
             * Format: date-time
             * @description 申請時間
             */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 僅供人工參考，非推播識別碼 */
            lineId: string | null;
            /** @description 民眾備註 */
            note: string | null;
            /** @description 內部備註（不公開） */
            internalNote: string | null;
            /** @description 建立時的服務與時段 */
            snapshot: components["schemas"]["AppointmentSnapshotDto"];
            /** @description 目前可以變更成的狀態（完成只在已確認且時段已開始時出現） */
            allowedStatuses: components["schemas"]["AppointmentTargetStatus"][];
            /** @description 可改期（待確認或已確認） */
            canReschedule: boolean;
        };
        AppointmentListItemDto: {
            /** Format: uuid */
            id: string;
            /** @description 預約編號 */
            reference: string;
            /** @description 服務對象姓名 */
            participantName: string;
            /** @description 正規化後的電話（只有數字，可直接 tel: 撥打） */
            phone: string;
            status: components["schemas"]["AppointmentStatus"];
            /** @description 目前服務 */
            service: components["schemas"]["AppointmentServiceRefDto"];
            /** @description 目前的第一個時段；預約時間為 slot.startsAt ～ endSlot.endsAt */
            slot: components["schemas"]["AppointmentSlotRefDto"];
            /** @description 目前的最後一個時段；只占一個時段時與 slot 相同 */
            endSlot: components["schemas"]["AppointmentSlotRefDto"];
            /** @description 占用的連續時段數 */
            slotCount: number;
            /** @description 建立時的服務名稱 */
            serviceNameSnapshot: string;
            /** @description 待確認且申請已超過 24 小時（不會自動失效） */
            waitingOverdue: boolean;
            /**
             * Format: date-time
             * @description 個人資料刪除時間（滿三年自動清除或管理員提前刪除）；有值時姓名為替代文字、電話為空字串，且不能再處理
             */
            erasedAt: string | null;
            /** @description 樂觀鎖版本；操作時帶 expectedVersion */
            version: number;
            /**
             * Format: date-time
             * @description 申請時間
             */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        /** @enum {string} */
        AppointmentLogAction: "CREATED" | "STATUS_CHANGED" | "RESCHEDULED" | "NOTE_UPDATED" | "DATA_ERASED";
        AppointmentLogDto: {
            /** Format: uuid */
            id: string;
            action: components["schemas"]["AppointmentLogAction"];
            /** @description 後台操作者；民眾申請為 null */
            actor: components["schemas"]["AppointmentActorDto"] | null;
            fromStatus: components["schemas"]["AppointmentStatus"] | null;
            toStatus: components["schemas"]["AppointmentStatus"] | null;
            /** @description 改期前的第一個時段 */
            fromSlot: components["schemas"]["AppointmentSlotRefDto"] | null;
            /** @description 改期後（或建立時）的第一個時段 */
            toSlot: components["schemas"]["AppointmentSlotRefDto"] | null;
            /** @description 改期前的最後一個時段；時間為 fromSlot.startsAt ～ fromEndSlot.endsAt */
            fromEndSlot: components["schemas"]["AppointmentSlotRefDto"] | null;
            /** @description 改期後（或建立時）的最後一個時段 */
            toEndSlot: components["schemas"]["AppointmentSlotRefDto"] | null;
            fromService: components["schemas"]["AppointmentServiceRefDto"] | null;
            toService: components["schemas"]["AppointmentServiceRefDto"] | null;
            reason: string | null;
            /** Format: date-time */
            createdAt: string;
        };
        AppointmentReceiptDto: {
            /**
             * @description 申請編號；不授予查閱或修改權限
             * @example NT261210-7K3QM
             */
            reference: string;
            /** @description 建立當下的狀態（PENDING 待宮方確認） */
            status: components["schemas"]["AppointmentStatus"];
            /** @description 申請的服務名稱 */
            serviceName: string;
            /**
             * Format: date
             * @description 台北日期
             */
            date: string;
            /**
             * @description 第一個時段的開始
             * @example 09:00
             */
            startTime: string;
            /**
             * @description 最後一個時段的結束（多時段時為整段的結束）
             * @example 10:00
             */
            endTime: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
        };
        AppointmentServiceRefDto: {
            /** Format: uuid */
            id: string;
            code: string;
            /** @description 目前名稱 */
            name: string;
        };
        AppointmentSlotRefDto: {
            /** Format: uuid */
            id: string;
            /**
             * Format: date
             * @description 台北日期
             */
            date: string;
            /** @example 09:00 */
            startTime: string;
            /** @example 10:00 */
            endTime: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
        };
        AppointmentSnapshotDto: {
            serviceCode: string;
            serviceName: string;
            /** Format: date */
            date: string;
            /** @example 09:00 */
            startTime: string;
            /** @example 10:00 */
            endTime: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
        };
        /** @enum {string} */
        AppointmentStatus: "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "REJECTED";
        /**
         * @description 目前可以變更成的狀態（完成只在已確認且時段已開始時出現）
         * @enum {string}
         */
        AppointmentTargetStatus: "CONFIRMED" | "COMPLETED" | "CANCELLED" | "REJECTED";
        ArchiveContentDto: {
            /** @description 畫面載入時的 draftVersion；不一致回 409 EDIT_CONFLICT */
            expectedVersion: number;
            /** @description 封存原因（寫入操作紀錄） */
            reason?: string;
            /** @description SERVICE：已確認的未來有效預約數 */
            confirmedActiveAppointments?: number;
        };
        AuditActorDto: {
            /** Format: uuid */
            id: string;
            displayName: string;
        };
        /** @enum {string} */
        AuditCategory: "appointment" | "slot" | "booking_service" | "content" | "media" | "account" | "auth" | "maintenance" | "other";
        AuditLogDto: {
            /** @description 紀錄 ID（與 source 一起唯一） */
            id: string;
            /**
             * @description audit：操作稽核；appointment_log：預約時間軸
             * @enum {string}
             */
            source: "audit" | "appointment_log";
            category: components["schemas"]["AuditCategory"];
            /** @description 對象種類，例如 appointment、content_entry、media_asset */
            resourceType: string;
            resourceId: string | null;
            /** @description 動作，例如 content.published、appointment.rescheduled */
            action: string;
            /** @description 後台操作者；系統或民眾操作為 null */
            actor: components["schemas"]["AuditActorDto"] | null;
            /** @description 變更欄位與必要差異（已剔除密碼、Token、Cookie 等敏感資料） */
            changes: {
                [key: string]: unknown;
            } | null;
            requestId: string | null;
            /** Format: date-time */
            createdAt: string;
        };
        AuthUserDto: {
            /** Format: uuid */
            id: string;
            /** Format: email */
            email: string;
            displayName: string;
            role: components["schemas"]["AdminRole"];
        };
        BatchCreateSlotsDto: {
            /**
             * Format: date
             * @description 台北日期
             */
            date: string;
            /** @description 要建立的起訖時間；每一項各自檢查 */
            items: components["schemas"]["SlotBatchTimeDto"][];
            /** @default 1 */
            capacity: number;
            /** @default true */
            isOpen: boolean;
            /** @description 接受的服務（booking_services.id） */
            serviceIds: string[];
            internalNote?: string | null;
            /** @description true 只預覽（不寫入），false 實際建立沒有衝突的項目 */
            dryRun: boolean;
        };
        BookingServiceActorDto: {
            /** Format: uuid */
            id: string;
            displayName: string;
        };
        BookingServiceDto: {
            /**
             * Format: uuid
             * @description booking_services.id；預約、時段都以此識別服務
             */
            id: string;
            /** @description 穩定識別碼，改文案不變 */
            code: string;
            /**
             * Format: uuid
             * @description 對應的 SERVICE 內容；修改介紹請到 /admin/content/services/:contentEntryId
             */
            contentEntryId: string;
            /** @description 目前名稱（已發布版本優先，否則草稿） */
            name: string;
            slug: string | null;
            /** @description PUBLISHED 官網可見；UNPUBLISHED 未發布或已下架；ARCHIVED 已封存 */
            publicStatus: components["schemas"]["BookingServicePublicStatus"];
            /** @description 預約開關；民眾可申請還需內容已發布與接受此服務的時段 */
            bookingEnabled: boolean;
            /** @description 特殊日期服務（只出現在明確加入此服務的時段，由宮方排定） */
            specialDateOnly: boolean;
            /** @description 可連續預約多個時段（例如以一小時為單位、可約多個小時）；關閉時一筆只占一個時段 */
            allowMultiSlot: boolean;
            /** @description 內容已發布且預約開啟，民眾可以申請 */
            bookable: boolean;
            /** @description 接受此服務、尚未開始的時段數 */
            futureSlotCount: number;
            /** @description 其中開放中的時段數 */
            futureOpenSlotCount: number;
            /** @description 此服務尚未結束的有效預約數（待確認＋已確認；連續多個時段的預約以最後一個時段的結束判斷） */
            futureActiveAppointmentCount: number;
            /** @description 樂觀鎖版本；PATCH 時帶 expectedVersion */
            version: number;
            /** Format: date-time */
            updatedAt: string;
            /** @description 最後一次修改預約設定的管理員；尚未修改過（由內容建立或初始化資料）為 null */
            updatedBy: components["schemas"]["BookingServiceActorDto"] | null;
        };
        /**
         * @description PUBLISHED 官網可見；UNPUBLISHED 未發布或已下架；ARCHIVED 已封存
         * @enum {string}
         */
        BookingServicePublicStatus: "PUBLISHED" | "UNPUBLISHED" | "ARCHIVED";
        BookingWindowDto: {
            /**
             * Format: date
             * @description 可申請的第一天（台北日期）
             */
            from: string;
            /**
             * Format: date
             * @description 可申請的最後一天（台北日期，含）
             */
            to: string;
        };
        BulkDeleteSlotsDto: {
            /** @description 要刪除的時段；各自獨立判斷，不檢查版本 */
            slotIds: string[];
        };
        ChangePasswordDto: {
            /** Format: password */
            currentPassword: string;
            /** Format: password */
            newPassword: string;
        };
        ContentBookingDto: {
            /**
             * Format: uuid
             * @description booking_services.id
             */
            serviceId: string;
            /** @description 建立後穩定的服務代碼 */
            code: string;
            bookingEnabled: boolean;
            specialDateOnly: boolean;
            /** @description 可連續預約多個時段 */
            allowMultiSlot: boolean;
        };
        ContentEntryDetailDto: {
            /** Format: uuid */
            id: string;
            kind: components["schemas"]["ContentKind"];
            key: string | null;
            slug: string | null;
            /** @description slug 只在從未發布前可修改 */
            slugEditable: boolean;
            /** @description 固定單筆內容（HOME、TEMPLE、SITE_SETTINGS），不可新增、下架、封存 */
            singleton: boolean;
            /** @description 草稿的名稱／標題 */
            title: string;
            /** @description 工作草稿版本；所有變更都要帶 expectedVersion */
            draftVersion: number;
            /** @description 工作草稿 payload */
            draft: components["schemas"]["HomePayloadDto"] | components["schemas"]["TemplePayloadDto"] | components["schemas"]["SiteSettingsPayloadDto"] | components["schemas"]["ServicePayloadDto"] | components["schemas"]["EventPayloadDto"] | components["schemas"]["DeityPayloadDto"] | components["schemas"]["PriestPayloadDto"];
            published: components["schemas"]["ContentPublishedStateDto"] | null;
            hasUnpublishedChanges: boolean;
            /** @description 待審資訊；未送審或送審後已編輯、還原、發布時為 null（排序、下架、封存不影響） */
            review: components["schemas"]["ContentReviewStateDto"] | null;
            /** Format: date-time */
            archivedAt: string | null;
            /** Format: date-time */
            firstPublishedAt: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            lastEditedBy: components["schemas"]["ContentUserDto"] | null;
            /** Format: date-time */
            lastEditedAt: string | null;
            /** @description SERVICE 的預約設定（唯讀；在預約服務設定修改） */
            booking: components["schemas"]["ContentBookingDto"] | null;
        };
        ContentErrorBodyDto: {
            /** @description 錯誤碼，前端依此判斷行為 */
            code: components["schemas"]["ErrorCode"];
            /** @description 給使用者閱讀的訊息（繁體中文） */
            message: string;
            /** @description 欄位錯誤；葉節點為訊息陣列，巢狀物件／陣列以屬性名或索引為鍵 */
            fieldErrors: components["schemas"]["FieldErrors"];
            /** @description 對應回應標頭 X-Request-Id，回報問題時提供 */
            requestId: string;
            /** @description EDIT_CONFLICT：伺服器目前的草稿與狀態 */
            current?: components["schemas"]["ContentEntryDetailDto"];
            /** @description CONTENT_IN_USE：需要先更新的公開引用來源 */
            references?: components["schemas"]["ContentReferenceDto"][];
            /** @description SERVICE 下架／封存未確認時：目前未來有效預約數 */
            futureActiveAppointments?: number;
            /** @description PUBLISH_BLOCKED：發布前檢查的問題清單 */
            issues?: components["schemas"]["ContentPublishIssueDto"][];
        };
        ContentErrorResponseDto: {
            error: components["schemas"]["ContentErrorBodyDto"];
        };
        ContentImpactDto: {
            /** @description 目前公開內容對此項的引用；下架／封存前須先更新 */
            publicReferences: components["schemas"]["ContentReferenceDto"][];
            /** @description SERVICE：未來的有效預約數（PENDING、CONFIRMED）；其他種類為 null */
            futureActiveAppointments: number | null;
        };
        /** @enum {string} */
        ContentKind: "HOME" | "TEMPLE" | "SITE_SETTINGS" | "SERVICE" | "EVENT" | "DEITY" | "PRIEST";
        ContentListItemDto: {
            /** Format: uuid */
            id: string;
            kind: components["schemas"]["ContentKind"];
            /** @description 單筆內容的固定 key（home、temple、site-settings） */
            key: string | null;
            slug: string | null;
            /** @description 草稿的名稱／標題 */
            title: string;
            /** @description DEITY 的草稿分類 */
            category: components["schemas"]["DeityCategory"] | null;
            /**
             * Format: date
             * @description EVENT 的草稿日期
             */
            date: string | null;
            /** @description 草稿順序 */
            sortOrder: number | null;
            /** @description 公開版本的順序（未發布為 null） */
            publishedSortOrder: number | null;
            /** @description 目前有公開版本 */
            published: boolean;
            publishedRevisionNo: number | null;
            /** @description 草稿與公開版本不同，或從未發布 */
            hasUnpublishedChanges: boolean;
            /** @description 待審：已送審且之後沒有編輯、還原或發布（編輯、還原、發布會清除送審標記） */
            reviewPending: boolean;
            /** Format: date-time */
            archivedAt: string | null;
            /**
             * Format: date-time
             * @description 第一次發布時間；有值但 published=false 表示已下架
             */
            firstPublishedAt: string | null;
            draftVersion: number;
            /** Format: date-time */
            updatedAt: string;
            /** @description 最後操作者（依操作紀錄） */
            lastEditedBy: components["schemas"]["ContentUserDto"] | null;
            /** Format: date-time */
            lastEditedAt: string | null;
        };
        ContentPreviewDto: {
            kind: components["schemas"]["ContentKind"];
            /**
             * Format: uuid
             * @description 預覽的版本；null 表示工作草稿
             */
            revisionId: string | null;
            /** @description HOME／TEMPLE／SITE_SETTINGS：以草稿替換該部分後的整站資料 */
            site: components["schemas"]["PublicSiteDto"] | null;
            service: components["schemas"]["PublicServiceDetailDto"] | null;
            event: components["schemas"]["PublicEventDetailDto"] | null;
            deity: components["schemas"]["PublicDeityDto"] | null;
            priest: components["schemas"]["PublicPriestDto"] | null;
        };
        ContentPublishCheckDto: {
            /** @description 沒有問題，可以發布 */
            ok: boolean;
            /** @description 草稿與公開版本相同（發布會回「已是目前版本」） */
            unchanged: boolean;
            issues: components["schemas"]["ContentPublishIssueDto"][];
        };
        ContentPublishIssueDto: {
            /** @description payload 欄位路徑，例如 name、heroImage、featuredPriestIds.0、intro.content.2 */
            path: string;
            /**
             * @description MISSING 必填缺漏、INVALID 格式、MEDIA 媒體未完成或已回收、REFERENCE 引用失效、LINK 連結錯誤
             * @enum {string}
             */
            category: "MISSING" | "INVALID" | "MEDIA" | "REFERENCE" | "LINK";
            message: string;
        };
        ContentPublishResultDto: {
            /**
             * @description UNCHANGED：草稿與公開版本相同，未建立新版本
             * @enum {string}
             */
            status: "PUBLISHED" | "UNCHANGED";
            /** @description 例如「已發布」或「已是目前版本」 */
            message: string;
            /** @description 目前公開版本編號 */
            revisionNo: number;
            entry: components["schemas"]["ContentEntryDetailDto"];
        };
        ContentPublishedStateDto: {
            /** Format: uuid */
            revisionId: string;
            revisionNo: number;
            /**
             * Format: date-time
             * @description 此公開版本建立時間
             */
            publishedAt: string;
            /** @description 目前公開的 payload */
            payload: components["schemas"]["HomePayloadDto"] | components["schemas"]["TemplePayloadDto"] | components["schemas"]["SiteSettingsPayloadDto"] | components["schemas"]["ServicePayloadDto"] | components["schemas"]["EventPayloadDto"] | components["schemas"]["DeityPayloadDto"] | components["schemas"]["PriestPayloadDto"];
        };
        /**
         * @description DRAFT：目前草稿；REVISION：保留版本
         * @enum {string}
         */
        ContentRefScope: "DRAFT" | "REVISION";
        ContentReferenceDto: {
            /**
             * Format: uuid
             * @description 引用來源內容
             */
            entryId: string;
            kind: components["schemas"]["ContentKind"];
            /** @description 來源名稱 */
            title: string;
            /** @description 來源欄位，例如 featuredPriestIds.0、mainDeityId */
            fieldPath: string;
            /** @description 人看得懂的說明，例如「首頁的精選道長」 */
            label: string;
        };
        ContentReviewStateDto: {
            /** @description 送審時的 draftVersion */
            requestedVersion: number;
            requestedBy: components["schemas"]["ContentUserDto"] | null;
            /** Format: date-time */
            requestedAt: string;
        };
        ContentRevisionDetailDto: {
            /** Format: uuid */
            id: string;
            revisionNo: number;
            /** @description SEED 初始化、CHECKPOINT 明確儲存、SUBMIT 送審、PUBLISH 發布、ORDER 發布排序 */
            source: components["schemas"]["ContentRevisionSource"];
            createdBy: components["schemas"]["ContentUserDto"] | null;
            /** Format: date-time */
            createdAt: string;
            /** @description 目前公開中的版本 */
            isPublished: boolean;
            /** @description 名稱／標題（版本當時） */
            title: string;
            /** @description 版本快照 */
            payload: components["schemas"]["HomePayloadDto"] | components["schemas"]["TemplePayloadDto"] | components["schemas"]["SiteSettingsPayloadDto"] | components["schemas"]["ServicePayloadDto"] | components["schemas"]["EventPayloadDto"] | components["schemas"]["DeityPayloadDto"] | components["schemas"]["PriestPayloadDto"];
        };
        ContentRevisionListItemDto: {
            /** Format: uuid */
            id: string;
            revisionNo: number;
            /** @description SEED 初始化、CHECKPOINT 明確儲存、SUBMIT 送審、PUBLISH 發布、ORDER 發布排序 */
            source: components["schemas"]["ContentRevisionSource"];
            createdBy: components["schemas"]["ContentUserDto"] | null;
            /** Format: date-time */
            createdAt: string;
            /** @description 目前公開中的版本 */
            isPublished: boolean;
            /** @description 名稱／標題（版本當時） */
            title: string;
        };
        /**
         * @description SEED 初始化、CHECKPOINT 明確儲存、SUBMIT 送審、PUBLISH 發布、ORDER 發布排序
         * @enum {string}
         */
        ContentRevisionSource: "SEED" | "CHECKPOINT" | "SUBMIT" | "PUBLISH" | "ORDER";
        ContentUserDto: {
            /** Format: uuid */
            id: string;
            displayName: string;
        };
        CopySlotsDto: {
            /** @description 要複製設定的時段（時刻、長度、名額、開放狀態、服務、內部說明）；不複製預約 */
            sourceSlotIds: string[];
            /** @description 目標台北日期 */
            targetDates: string[];
            /** @description true 只預覽（不寫入），false 實際建立沒有衝突的項目 */
            dryRun: boolean;
        };
        CreateAppointmentDto: {
            /**
             * Format: uuid
             * @description booking_services.id
             */
            serviceId: string;
            /**
             * Format: uuid
             * @description 第一個時段
             */
            slotId: string;
            /** @description 從 slotId 起連續占用的時段數（含 slotId），未提供時為 1。後續時段必須緊接前一個時段的結束時間、接受同一服務、開放且有名額；服務未開啟「可連續預約多個時段」（allowMultiSlot）時只能是 1 */
            slotCount?: number;
            /** @description 接受服務者姓名（一筆一位） */
            participantName: string;
            /**
             * @description 可含空白、括號、連字號、點與 +886；後端正規化後保存
             * @example 0912-345-678
             */
            phone: string;
            lineId?: string | null;
            note?: string | null;
        };
        CreateContentDto: {
            /** @description 多筆內容的網址代稱；省略時自動產生 */
            slug?: string;
            /** @description 初始草稿；可只給部分欄位，其餘以預設值補齊。kind 須與路徑相同 */
            payload?: components["schemas"]["HomePayloadDto"] | components["schemas"]["TemplePayloadDto"] | components["schemas"]["SiteSettingsPayloadDto"] | components["schemas"]["ServicePayloadDto"] | components["schemas"]["EventPayloadDto"] | components["schemas"]["DeityPayloadDto"] | components["schemas"]["PriestPayloadDto"];
        };
        CreateInternalScheduleDto: {
            /** @description 名稱（去除前後空白） */
            title: string;
            /** @description 備註；空白視為 null */
            note?: string | null;
            /**
             * Format: date
             * @description 台北日期；可以是過去的日期
             */
            date: string;
            /** @description true 整天（忽略起訖時間）；false 需要起訖時間 */
            allDay: boolean;
            /**
             * @description 台北時間 HH:mm；allDay=false 時必填
             * @example 09:00
             */
            startTime?: string;
            /**
             * @description 台北時間 HH:mm，必須晚於開始；allDay=false 時必填
             * @example 12:00
             */
            endTime?: string;
        };
        CreateSlotDto: {
            /**
             * Format: date
             * @description 台北日期
             */
            date: string;
            /**
             * @description 台北時間 HH:mm
             * @example 09:00
             */
            startTime: string;
            /**
             * @description 台北時間 HH:mm，必須晚於開始
             * @example 10:00
             */
            endTime: string;
            /** @default 1 */
            capacity: number;
            /** @default true */
            isOpen: boolean;
            /** @description 接受的服務（booking_services.id） */
            serviceIds: string[];
            internalNote?: string | null;
        };
        CsrfTokenDto: {
            /** @description 變更請求需放在 X-CSRF-Token 標頭 */
            token: string;
        };
        DashboardAppointmentsDto: {
            /**
             * Format: date
             * @description 台北今天
             */
            today: string;
            /** @description 今天（台北）時段的預約數（含所有狀態），對應列表 from=today&to=today */
            todayCount: number;
            /** @description 今天的預約（含所有狀態，依時間，最多 20 筆） */
            todayItems: components["schemas"]["AppointmentListItemDto"][];
            /** @description 全部待確認數（列表 status=PENDING） */
            pendingCount: number;
            /** @description 待確認且等待超過 24 小時（列表 overdue=true） */
            overdueCount: number;
            /** @description 近期已確認：今天起尚未結束的已確認預約（依時間，最多 5 筆） */
            upcomingConfirmed: components["schemas"]["AppointmentListItemDto"][];
        };
        DashboardAppointmentsSectionDto: {
            data: components["schemas"]["DashboardAppointmentsDto"] | null;
            error: components["schemas"]["DashboardSectionErrorDto"] | null;
        };
        DashboardContentDto: {
            /** @description 待審內容數 */
            pendingReviewCount: number;
            /** @description 最近送審（最多 5 筆） */
            pendingReview: components["schemas"]["DashboardContentItemDto"][];
            /** @description 近期發布（最多 5 筆） */
            recentPublished: components["schemas"]["DashboardContentItemDto"][];
        };
        DashboardContentItemDto: {
            /** Format: uuid */
            entryId: string;
            kind: components["schemas"]["ContentKind"];
            /** @description 標題（名稱） */
            title: string;
            /**
             * Format: date-time
             * @description 送審時間或發布時間
             */
            at: string;
        };
        DashboardContentSectionDto: {
            data: components["schemas"]["DashboardContentDto"] | null;
            error: components["schemas"]["DashboardSectionErrorDto"] | null;
        };
        DashboardDto: {
            /** Format: date-time */
            generatedAt: string;
            appointments: components["schemas"]["DashboardAppointmentsSectionDto"];
            content: components["schemas"]["DashboardContentSectionDto"];
        };
        DashboardSectionErrorDto: {
            code: components["schemas"]["ErrorCode"];
            /** @description 給使用者閱讀的訊息 */
            message: string;
        };
        /**
         * @description MAIN 主祀、COMPANION 陪祀、GUARDIAN 護法
         * @enum {string}
         */
        DeityCategory: "MAIN" | "COMPANION" | "GUARDIAN";
        DeityPayloadDto: {
            /**
             * @description 內容種類（discriminator） (enum property replaced by openapi-typescript)
             * @enum {string}
             */
            kind: "DEITY";
            name: string;
            /** @description MAIN 主祀、COMPANION 陪祀、GUARDIAN 護法 */
            category: components["schemas"]["DeityCategory"];
            /** @description 介紹（發布前由管理員確認） */
            description: components["schemas"]["RichTextDocDto"] | null;
            /** @description 照片（身分人工選定） */
            image: components["schemas"]["ImageRefDto"] | null;
            /** @description 奉祀尊數（MAIN 使用） */
            statueCount: number | null;
            /** @description MAIN 使用；空字串表示未確認 */
            ancestralTemple: string;
            /** @description 公開順序，小的在前；經「發布排序」生效 */
            sortOrder: number;
        };
        EraseAppointmentDto: {
            expectedVersion: number;
        };
        ErrorBodyDto: {
            /** @description 錯誤碼，前端依此判斷行為 */
            code: components["schemas"]["ErrorCode"];
            /** @description 給使用者閱讀的訊息（繁體中文） */
            message: string;
            /** @description 欄位錯誤；葉節點為訊息陣列，巢狀物件／陣列以屬性名或索引為鍵 */
            fieldErrors: components["schemas"]["FieldErrors"];
            /** @description 對應回應標頭 X-Request-Id，回報問題時提供 */
            requestId: string;
        };
        /**
         * @description 錯誤碼，前端依此判斷行為
         * @enum {string}
         */
        ErrorCode: "VALIDATION_ERROR" | "BAD_REQUEST" | "UNAUTHENTICATED" | "FORBIDDEN" | "CSRF_INVALID" | "NOT_FOUND" | "CONFLICT" | "SLOT_FULL" | "SLOT_CLOSED" | "SERVICE_UNAVAILABLE" | "INVALID_TRANSITION" | "EDIT_CONFLICT" | "IDEMPOTENCY_CONFLICT" | "MEDIA_IN_USE" | "CONTENT_IN_USE" | "LAST_SUPERVISOR" | "SLOT_OVERLAP" | "MEDIA_NOT_READY" | "PUBLISH_BLOCKED" | "MAINTENANCE_LOCKED" | "TOKEN_INVALID" | "MAIL_DELIVERY_FAILED" | "PAYLOAD_TOO_LARGE" | "UNSUPPORTED_MEDIA_TYPE" | "RATE_LIMITED" | "INTERNAL_ERROR" | "DEPENDENCY_UNAVAILABLE" | "SLOT_BLOCKED" | "SLOT_IN_USE";
        ErrorResponseDto: {
            error: components["schemas"]["ErrorBodyDto"];
        };
        EventPayloadDto: {
            /**
             * @description 內容種類（discriminator） (enum property replaced by openapi-typescript)
             * @enum {string}
             */
            kind: "EVENT";
            title: string;
            /**
             * Format: date
             * @description 活動日期（台北曆日 YYYY-MM-DD）
             */
            date: string | null;
            /** @description 開始時間 HH:mm；null 表示整日 */
            startTime: string | null;
            /** @description 結束時間 HH:mm；填寫時必須有開始時間且晚於開始 */
            endTime: string | null;
            location: string;
            summary: string;
            /** @description 活動說明 */
            description: components["schemas"]["RichTextDocDto"] | null;
            /** @description 可說明以官方 LINE／電話報名；空字串表示沒有 */
            registration: string;
            /** @description 報名連結：站內路徑、tel: 或 https */
            registrationLink: components["schemas"]["ActionLinkDto"] | null;
            /** @description 封面 */
            cover: components["schemas"]["ImageRefDto"] | null;
            /** @description 示範內容（只供本機展示），官網標示「示範」 */
            isDemo: boolean;
            /** @description 公開順序，小的在前；經「發布排序」生效 */
            sortOrder: number;
            seo: components["schemas"]["SeoDto"];
        };
        ExpectedVersionDto: {
            /** @description 畫面載入時的 draftVersion；不一致回 409 EDIT_CONFLICT */
            expectedVersion: number;
        };
        /** @description 欄位錯誤；值為訊息陣列或下一層欄位錯誤 */
        FieldErrors: {
            [key: string]: string[] | components["schemas"]["FieldErrors"];
        };
        ForgotPasswordDto: {
            /**
             * Format: email
             * @example admin@example.com
             */
            email: string;
        };
        /**
         * @description PAPER 米白（預設）、SAND 淺米、INK 深墨、VERMILION 朱紅、CUSTOM 自訂底色
         * @enum {string}
         */
        HeaderThemePreset: "PAPER" | "SAND" | "INK" | "VERMILION" | "CUSTOM";
        HomePayloadDto: {
            /**
             * @description 內容種類（discriminator） (enum property replaced by openapi-typescript)
             * @enum {string}
             */
            kind: "HOME";
            /** @description 主視覺照片 */
            heroImage: components["schemas"]["ImageRefDto"] | null;
            /** @description 可含換行 */
            tagline: string;
            /** @description 主視覺下方的說明 */
            lead: string;
            /** @description 本宮簡介 */
            intro: components["schemas"]["RichTextDocDto"] | null;
            /** @description 主要行動按鈕；null 時官網顯示 LINE 諮詢 */
            primaryCta: components["schemas"]["ActionLinkDto"] | null;
            /** @description 宮內照片 */
            interiorImage: components["schemas"]["ImageRefDto"] | null;
            /** @description 六個固定區塊各出現一次，依陣列順序顯示 */
            sections: components["schemas"]["HomeSectionDto"][];
            /** @description 精選服務（SERVICE id）；空陣列時官網顯示全部已發布服務 */
            featuredServiceIds: string[];
            /** @description 精選道長（PRIEST id） */
            featuredPriestIds: string[];
            seo: components["schemas"]["SeoDto"];
        };
        HomeSectionDto: {
            type: components["schemas"]["HomeSectionType"];
            visible: boolean;
        };
        /** @enum {string} */
        HomeSectionType: "hero" | "intro" | "services" | "events" | "priest" | "contact";
        ImageRefDto: {
            /** Format: uuid */
            mediaId: string;
            /** @description 替代文字；空字串時發布會帶入媒體的預設替代文字 */
            alt: string;
            /** @description 焦點 X（0..1） */
            focalX: number;
            /** @description 焦點 Y（0..1） */
            focalY: number;
            /** @description 放大倍率：1 為填滿版面框；大於 1 時以焦點為中心放大裁切。未填視為 1 */
            zoom?: number;
        };
        InternalScheduleDto: {
            /** Format: uuid */
            id: string;
            title: string;
            note: string | null;
            /** @description 整天（台北當日 00:00 到次日 00:00） */
            allDay: boolean;
            /**
             * Format: date
             * @description 台北日期
             */
            date: string;
            /**
             * @description 台北時間 HH:mm；整天時為 null
             * @example 09:00
             */
            startTime: string | null;
            /**
             * @description 台北時間 HH:mm；整天時為 null
             * @example 12:00
             */
            endTime: string | null;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
            version: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        InviteAdminUserDto: {
            /**
             * Format: email
             * @example staff@example.com
             */
            email: string;
            displayName: string;
            /** @description 省略時為管理員（SUPERVISOR）。後台只有一種身分；ADMIN 是舊的一般管理員（不能發布），僅為相容保留 */
            role?: components["schemas"]["AdminRole"];
        };
        LivenessDto: {
            /** @enum {string} */
            status: "ok";
        };
        LoginDto: {
            /**
             * Format: email
             * @example admin@example.com
             */
            email: string;
            /** Format: password */
            password: string;
        };
        LoginResultDto: {
            user: components["schemas"]["AuthUserDto"];
            /** @description 登入後重新產生的 CSRF token，之後的變更請求改用此值 */
            csrfToken: string;
        };
        /**
         * @description PENDING 寄送中、SENT 已寄出、FAILED 寄送失敗
         * @enum {string}
         */
        MailDeliveryStatus: "PENDING" | "SENT" | "FAILED";
        /** @enum {string} */
        MaintenanceKind: "BACKUP" | "RESTORE" | "MEDIA_IMPORT";
        MaintenanceRunDto: {
            /** Format: uuid */
            id: string;
            kind: components["schemas"]["MaintenanceKind"];
            status: components["schemas"]["MaintenanceStatus"];
            /** @description 紀錄為執行中，但已沒有程序持有維護鎖（作業中斷） */
            interrupted: boolean;
            /** Format: date-time */
            startedAt: string;
            /** Format: date-time */
            finishedAt: string | null;
            /** @description 耗時（毫秒） */
            durationMs: number | null;
            /** @description 備份資料夾名稱（備份：產生的資料夾；還原：來源資料夾） */
            backupName: string | null;
            /** @description 備份資料夾位置（相對專案根目錄），供還原指令使用 */
            backupPath: string | null;
            /** @description 是否為可用備份：備份成功、manifest 仍在且沒有未完成標記（還原前仍會逐檔校驗） */
            usable: boolean;
            /** @description 結果摘要（筆數、檔案數、版本等）；不含連線資訊或憑證 */
            summary: {
                [key: string]: unknown;
            } | null;
            /** @description 失敗原因 */
            errorMessage: string | null;
            /** @description 發起者（本機指令的作業系統使用者） */
            initiatedBy: string;
            initiatedByUser: components["schemas"]["MaintenanceRunUserDto"] | null;
        };
        MaintenanceRunUserDto: {
            /** Format: uuid */
            id: string;
            displayName: string;
        };
        /** @enum {string} */
        MaintenanceStatus: "RUNNING" | "SUCCEEDED" | "FAILED";
        MediaCreatorDto: {
            /** Format: uuid */
            id: string;
            displayName: string;
        };
        MediaDetailDto: {
            /** Format: uuid */
            id: string;
            /** @description 後台顯示名稱 */
            title: string;
            /** @description 上傳或匯入時的原檔名 */
            originalFilename: string;
            /**
             * @description 原檔 MIME（實際解碼結果）
             * @example image/jpeg
             */
            mime: string;
            /** @description 原檔大小（bytes） */
            bytes: number;
            /** @description 原圖寬度（已轉正）；處理完成前為 null */
            width: number | null;
            /** @description 原圖高度（已轉正）；處理完成前為 null */
            height: number | null;
            status: components["schemas"]["MediaStatus"];
            /** @description 處理失敗原因 */
            processingError: string | null;
            /** @description 可重新處理（處理失敗或處理中斷） */
            canRetry: boolean;
            /** @description 分類；null 為舊資料的未設定，視同「未分類」 */
            category: string | null;
            tags: string[];
            /** @description 預設替代文字；選用時帶入，可在各用途覆寫 */
            defaultAlt: string;
            /** @description 預設焦點 X（0–1，未設定為 0.5） */
            focalX: number;
            /** @description 預設焦點 Y（0–1，未設定為 0.5） */
            focalY: number;
            /** @description 樂觀鎖版本；PATCH 時以 expectedVersion 帶回 */
            version: number;
            /**
             * Format: date-time
             * @description 移入回收桶時間
             */
            trashedAt: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 被內容草稿或版本引用的次數 */
            usageCount: number;
            /** @description 縮圖網址（w400）；尚未 READY 為 null */
            thumbnailUrl: string | null;
            /** @description 預覽網址（w960）；尚未 READY 為 null */
            previewUrl: string | null;
            variants: components["schemas"]["MediaVariantDto"][];
            /** @description 原檔 SHA-256（hex） */
            sha256: string;
            /** @description UPLOAD：後台上傳；IMPORT：media:import 匯入 */
            source: components["schemas"]["MediaSource"];
            createdBy: components["schemas"]["MediaCreatorDto"] | null;
            /** @description 最後更新者：最近一次上傳、修改、回收、還原或重試的管理員；匯入建立且未經後台修改時為 null */
            updatedBy: components["schemas"]["MediaCreatorDto"] | null;
        };
        MediaFacetsDto: {
            /** @description 可選分類（建議值＋已使用值） */
            categories: string[];
            /** @description 已使用的標籤 */
            tags: string[];
        };
        MediaListItemDto: {
            /** Format: uuid */
            id: string;
            /** @description 後台顯示名稱 */
            title: string;
            /** @description 上傳或匯入時的原檔名 */
            originalFilename: string;
            /**
             * @description 原檔 MIME（實際解碼結果）
             * @example image/jpeg
             */
            mime: string;
            /** @description 原檔大小（bytes） */
            bytes: number;
            /** @description 原圖寬度（已轉正）；處理完成前為 null */
            width: number | null;
            /** @description 原圖高度（已轉正）；處理完成前為 null */
            height: number | null;
            status: components["schemas"]["MediaStatus"];
            /** @description 處理失敗原因 */
            processingError: string | null;
            /** @description 可重新處理（處理失敗或處理中斷） */
            canRetry: boolean;
            /** @description 分類；null 為舊資料的未設定，視同「未分類」 */
            category: string | null;
            tags: string[];
            /** @description 預設替代文字；選用時帶入，可在各用途覆寫 */
            defaultAlt: string;
            /** @description 預設焦點 X（0–1，未設定為 0.5） */
            focalX: number;
            /** @description 預設焦點 Y（0–1，未設定為 0.5） */
            focalY: number;
            /** @description 樂觀鎖版本；PATCH 時以 expectedVersion 帶回 */
            version: number;
            /**
             * Format: date-time
             * @description 移入回收桶時間
             */
            trashedAt: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 被內容草稿或版本引用的次數 */
            usageCount: number;
            /** @description 縮圖網址（w400）；尚未 READY 為 null */
            thumbnailUrl: string | null;
            /** @description 預覽網址（w960）；尚未 READY 為 null */
            previewUrl: string | null;
            variants: components["schemas"]["MediaVariantDto"][];
        };
        /** @enum {string} */
        MediaSortKey: "createdAt" | "title" | "bytes";
        /**
         * @description UPLOAD：後台上傳；IMPORT：media:import 匯入
         * @enum {string}
         */
        MediaSource: "UPLOAD" | "IMPORT";
        /** @enum {string} */
        MediaStatus: "PROCESSING" | "READY" | "FAILED";
        MediaUploadResultDto: {
            media: components["schemas"]["MediaDetailDto"];
            /** @description 原檔與既有媒體相同（依 SHA-256），未建立新資產 */
            duplicate: boolean;
            /** @description 給使用者的結果說明 */
            message: string;
        };
        MediaUsageDto: {
            /**
             * Format: uuid
             * @description 引用紀錄 id
             */
            id: string;
            /** Format: uuid */
            entryId: string;
            kind: components["schemas"]["ContentKind"];
            /** @description 內容種類名稱，例如「活動」 */
            kindLabel: string;
            /** @description 內容名稱 */
            entryTitle: string;
            /** @description 欄位路徑，例如 hero.image */
            fieldPath: string;
            /** @description DRAFT：目前草稿；REVISION：保留版本 */
            scope: components["schemas"]["ContentRefScope"];
            /** Format: uuid */
            revisionId: string | null;
            /** @description 版本號；草稿為 null */
            revisionNo: number | null;
            /** @description 此引用屬於目前公開中的版本 */
            isPublished: boolean;
            /** @description 後台編輯頁路徑 */
            editPath: string;
        };
        /** @enum {string} */
        MediaUsageFilter: "IN_USE" | "UNUSED";
        MediaVariantDto: {
            variant: components["schemas"]["MediaVariantName"];
            /** @description 實際寬度（已轉正） */
            width: number;
            /** @description 實際高度（已轉正） */
            height: number;
            bytes: number;
            /**
             * @description 圖片網址 /media/{mediaId}/{variant}
             * @example /media/00000000-0000-0000-0000-000000000000/w960
             */
            url: string;
        };
        /** @enum {string} */
        MediaVariantName: "w400" | "w960" | "w1600" | "w2400";
        PaginationMetaDto: {
            page: number;
            pageSize: number;
            total: number;
        };
        PriestPayloadDto: {
            /**
             * @description 內容種類（discriminator） (enum property replaced by openapi-typescript)
             * @enum {string}
             */
            kind: "PRIEST";
            name: string;
            daoName: string;
            lineage: string;
            /** @description 經歷 */
            bio: components["schemas"]["RichTextDocDto"] | null;
            /** @description 肖像 */
            image: components["schemas"]["ImageRefDto"] | null;
            /** @description 公開順序，小的在前；經「發布排序」生效 */
            sortOrder: number;
        };
        PublicActionLinkDto: {
            label: string;
            /** @description 站內路徑、tel: 或 https（後端已驗證） */
            href: string;
        };
        PublicBookingWindowDto: {
            startOffsetDays: number;
            days: number;
        };
        PublicDeitiesDto: {
            /** @description 主祀 */
            main: components["schemas"]["PublicDeityDto"][];
            /** @description 陪祀 */
            companions: components["schemas"]["PublicDeityDto"][];
            /** @description 護法 */
            guardians: components["schemas"]["PublicDeityDto"][];
        };
        PublicDeityDto: {
            /** Format: uuid */
            id: string;
            slug: string;
            name: string;
            category: components["schemas"]["DeityCategory"];
            /** @description 經確認並發布的介紹 */
            description: components["schemas"]["RichTextDocDto"] | null;
            image: components["schemas"]["PublicImageDto"] | null;
            statueCount: number | null;
            ancestralTemple: string | null;
            sortOrder: number;
        };
        PublicEventDetailDto: {
            /** Format: uuid */
            id: string;
            slug: string;
            title: string;
            /**
             * Format: date
             * @description 台北曆日 YYYY-MM-DD
             */
            date: string;
            /** @description HH:mm；null 為整日 */
            startTime: string | null;
            endTime: string | null;
            location: string;
            summary: string;
            cover: components["schemas"]["PublicImageDto"] | null;
            /** @description 依台北現在時間判斷：結束前（未填結束時間則當天結束前）為即將舉行 */
            upcoming: boolean;
            /** @description 示範內容，官網須標示「示範」 */
            isDemo: boolean;
            description: components["schemas"]["RichTextDocDto"] | null;
            registration: string | null;
            registrationLink: components["schemas"]["PublicActionLinkDto"] | null;
            seo: components["schemas"]["PublicSeoDto"];
        };
        PublicEventListDto: {
            /** @description 即將舉行：開始時間近的在前 */
            upcoming: components["schemas"]["PublicEventSummaryDto"][];
            /** @description 已結束：最近的在前 */
            past: components["schemas"]["PublicEventSummaryDto"][];
        };
        PublicEventSummaryDto: {
            /** Format: uuid */
            id: string;
            slug: string;
            title: string;
            /**
             * Format: date
             * @description 台北曆日 YYYY-MM-DD
             */
            date: string;
            /** @description HH:mm；null 為整日 */
            startTime: string | null;
            endTime: string | null;
            location: string;
            summary: string;
            cover: components["schemas"]["PublicImageDto"] | null;
            /** @description 依台北現在時間判斷：結束前（未填結束時間則當天結束前）為即將舉行 */
            upcoming: boolean;
            /** @description 示範內容，官網須標示「示範」 */
            isDemo: boolean;
        };
        PublicFacebookAccountDto: {
            /** @description 帳號說明，例如「南天宮」；未填時為空字串 */
            label: string;
            /** @description Facebook 粉絲專頁或個人檔案 https 網址 */
            url: string;
        };
        PublicHeaderThemeDto: {
            preset: components["schemas"]["HeaderThemePreset"];
            /** @description 自訂底色（#RRGGBB 小寫）；只有 preset 為 CUSTOM 時有值 */
            customColor: string | null;
        };
        PublicHomeDto: {
            heroImage: components["schemas"]["PublicImageDto"] | null;
            /** @description 可含換行 */
            tagline: string | null;
            lead: string | null;
            intro: components["schemas"]["RichTextDocDto"] | null;
            primaryCta: components["schemas"]["PublicActionLinkDto"] | null;
            interiorImage: components["schemas"]["PublicImageDto"] | null;
            /** @description 顯示中的區塊，依設定順序 */
            sections: components["schemas"]["HomeSectionType"][];
            /** @description 精選服務（只含已發布）；未設定精選時為全部已發布服務 */
            featuredServices: components["schemas"]["PublicServiceSummaryDto"][];
            /** @description 精選道長（只含已發布） */
            featuredPriests: components["schemas"]["PublicPriestDto"][];
            seo: components["schemas"]["PublicSeoDto"];
        };
        PublicImageDto: {
            /** Format: uuid */
            mediaId: string;
            alt: string;
            focalX: number;
            focalY: number;
            /** @description 放大倍率：1 為填滿版面框；大於 1 時以焦點為中心放大（transform-origin 同 object-position） */
            zoom: number;
            /** @description 原圖寬度 */
            width: number;
            /** @description 原圖高度 */
            height: number;
            /** @description 預設顯示的衍生圖網址 */
            src: string;
            /** @description 整張圖，依寬度由小到大；只列實際存在的衍生圖（w400／w960／w1600／w2400；首頁主視覺另含高解析整張圖 hero-full-{寬}） */
            srcSet: components["schemas"]["PublicImageSourceDto"][];
            /** @description 只有首頁主視覺：從原檔依 focalY 裁成 4:3 橫幅的高解析版（hero-{焦點}-{寬}），依寬度由小到大。以同一個 focalY 當 object-position 時，版面框寬高比 ≥ 4:3 的可見範圍與用 srcSet 相同；版面框比 4:3 窄時不可使用。還沒產生時不提供 */
            wideSrcSet?: components["schemas"]["PublicImageSourceDto"][];
            /** @description 只有首頁主視覺：與 wideSrcSet 相同裁切的 AVIF 橫幅，依寬度由小到大；瀏覽器不支援 AVIF 時改用 wideSrcSet。沒有時不提供 */
            wideAvifSrcSet?: components["schemas"]["PublicImageSourceDto"][];
            /** @description 只有首頁主視覺：整張圖的極小模糊預覽（data:image/webp;base64），照片下載完之前墊在底下。沒有時不提供 */
            placeholder?: string;
        };
        PublicImageSourceDto: {
            /** @description /media/{mediaId}/{variant} */
            url: string;
            width: number;
        };
        PublicInstagramAccountDto: {
            /** @description 帳號說明，例如「南天宮」；未填時為空字串 */
            label: string;
            /** @description Instagram 帳號 https 網址 */
            url: string;
        };
        PublicPriestDto: {
            /** Format: uuid */
            id: string;
            slug: string;
            name: string;
            daoName: string | null;
            lineage: string | null;
            bio: components["schemas"]["RichTextDocDto"] | null;
            image: components["schemas"]["PublicImageDto"] | null;
            sortOrder: number;
        };
        PublicSeoDefaultsDto: {
            siteTitle: string;
            description: string;
            ogImage: components["schemas"]["PublicImageDto"] | null;
        };
        PublicSeoDto: {
            /** @description 未填時由頁面標題衍生 */
            title: string | null;
            /** @description 未填時由摘要衍生 */
            description: string | null;
            ogImage: components["schemas"]["PublicImageDto"] | null;
        };
        PublicServiceBookingDto: {
            /**
             * Format: uuid
             * @description booking_services.id（預約 API 的 serviceId）
             */
            serviceId: string;
            /** @description 是否開放預約（booking_enabled）；實際可申請還需有接受此服務的時段 */
            enabled: boolean;
            /** @description 只在特定日期（天赦日等）辦理 */
            specialDateOnly: boolean;
            /** @description 可從一個時段起連續預約多個時段（POST /appointments 的 slotCount 可大於 1） */
            allowMultiSlot: boolean;
        };
        PublicServiceDetailDto: {
            /**
             * Format: uuid
             * @description 內容 id
             */
            id: string;
            slug: string;
            name: string;
            /** @description 代表字 */
            mark: string;
            tagline: string;
            image: components["schemas"]["PublicImageDto"] | null;
            sortOrder: number;
            booking: components["schemas"]["PublicServiceBookingDto"];
            intro: components["schemas"]["RichTextDocDto"] | null;
            /** @description 節日與日期表；沒有內容時為 null */
            schedule: components["schemas"]["PublicServiceScheduleDto"] | null;
            /** @description 一格一項的辦理項目；沒有內容時為 null */
            offerings: components["schemas"]["PublicServiceOfferingsDto"] | null;
            suitableFor: string[];
            preparation: string[];
            duration: string | null;
            fee: string | null;
            seo: components["schemas"]["PublicSeoDto"];
        };
        PublicServiceOfferingDto: {
            name: string;
            /** @description 項目說明，可含換行 */
            description: string | null;
            /** @description 辦理日期（文字） */
            when: string | null;
            fee: string | null;
            image: components["schemas"]["PublicImageDto"] | null;
        };
        PublicServiceOfferingsDto: {
            title: string | null;
            /** @description 在服務頁的位置：TOP 在服務資訊之前、BOTTOM 在服務資訊之後 */
            placement: components["schemas"]["ServiceOfferingsPlacement"];
            /** @description 一格一項；沒有名稱的格子不會出現在這裡 */
            items: components["schemas"]["PublicServiceOfferingDto"][];
        };
        PublicServiceScheduleDto: {
            title: string | null;
            /** @description 可含換行 */
            note: string | null;
            groups: components["schemas"]["PublicServiceScheduleGroupDto"][];
            /** @description 全年報名說明，可含換行；null 時不顯示 */
            annualSignup: string | null;
        };
        PublicServiceScheduleGroupDto: {
            name: string;
            /** @description 對象，例如「主旺男」 */
            audience: string | null;
            /** @description 祈求項目，例如「補文昌工作運」 */
            summary: string | null;
            /** @description 節日說明，可含換行 */
            description: string | null;
            /** @description 辦理日期（台北曆日 YYYY-MM-DD），由早到晚 */
            dates: string[];
        };
        PublicServiceSummaryDto: {
            /**
             * Format: uuid
             * @description 內容 id
             */
            id: string;
            slug: string;
            name: string;
            /** @description 代表字 */
            mark: string;
            tagline: string;
            image: components["schemas"]["PublicImageDto"] | null;
            sortOrder: number;
            booking: components["schemas"]["PublicServiceBookingDto"];
        };
        PublicServicesBannerDto: {
            /** @description 沒有照片時不顯示橫幅，維持一般標題 */
            image: components["schemas"]["PublicImageDto"] | null;
            /** @description 可含換行；null 時官網顯示預設說明 */
            text: string | null;
        };
        PublicSiteDto: {
            info: components["schemas"]["PublicSiteInfoDto"];
            temple: components["schemas"]["PublicTempleDto"];
            home: components["schemas"]["PublicHomeDto"];
            seo: components["schemas"]["PublicSeoDefaultsDto"];
            /** @description 隱私告知；未設定時為 null，官網顯示內建全文 */
            privacyNotice: components["schemas"]["RichTextDocDto"] | null;
            bookingNotice: string | null;
            bookingWindow: components["schemas"]["PublicBookingWindowDto"];
            /** @description 頂端列配色；字與按鈕顏色由官網依底色搭配 */
            headerTheme: components["schemas"]["PublicHeaderThemeDto"];
            /** @description 服務項目頁最上方的橫幅 */
            servicesBanner: components["schemas"]["PublicServicesBannerDto"];
        };
        PublicSiteInfoDto: {
            /** @description 完整宮名 */
            templeName: string;
            shortName: string;
            /** @description 沒有時為空字串 */
            subName: string;
            phoneDisplay: string;
            /** @description 由撥號電話計算的 tel: 連結；未設定時為空字串 */
            phoneHref: string;
            /** @description 官方 LINE https 網址；未設定時為空字串 */
            lineUrl: string;
            /** @description Instagram 帳號，依顯示順序；未設定時為空陣列 */
            instagramAccounts: components["schemas"]["PublicInstagramAccountDto"][];
            /** @description Facebook 帳號，依顯示順序；未設定時為空陣列 */
            facebookAccounts: components["schemas"]["PublicFacebookAccountDto"][];
            /** @description 完整地址（第一行＋第二行＋樓層） */
            address: string;
            addressLine1: string;
            addressLine2: string;
            floor: string | null;
            mapQuery: string;
            /** @description 嵌入地圖網址（由地圖查詢文字計算） */
            mapsEmbedUrl: string;
            /** @description Google 地圖路線網址 */
            mapsDirectionsUrl: string;
            mrt: string | null;
            parking: string | null;
            openingHours: string | null;
        };
        PublicSlotDto: {
            /** Format: uuid */
            id: string;
            /**
             * Format: date
             * @description 台北日期
             */
            date: string;
            /**
             * @description 台北時間 HH:mm
             * @example 09:00
             */
            startTime: string;
            /**
             * @description 台北時間 HH:mm
             * @example 10:00
             */
            endTime: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
            /** @description 剩餘名額；關閉時為 0 */
            remaining: number;
            /** @description AVAILABLE 可申請；FULL 額滿；CLOSED 宮方暫停此時段 */
            status: components["schemas"]["PublicSlotStatus"];
        };
        /**
         * @description AVAILABLE 可申請；FULL 額滿；CLOSED 宮方暫停此時段
         * @enum {string}
         */
        PublicSlotStatus: "AVAILABLE" | "FULL" | "CLOSED";
        PublicSlotsDto: {
            /** Format: uuid */
            serviceId: string;
            /** @description 目前公開的預約窗口 */
            window: components["schemas"]["BookingWindowDto"];
            /** @description 依開始時間排序 */
            slots: components["schemas"]["PublicSlotDto"][];
        };
        PublicTempleDto: {
            name: string;
            shortName: string;
            subName: string;
            lineage: string | null;
            principles: string[];
            history: components["schemas"]["RichTextDocDto"] | null;
            image: components["schemas"]["PublicImageDto"] | null;
            /** @description 主祀（祖廟、奉祀數量取自此神明的公開資料） */
            mainDeity: components["schemas"]["PublicDeityDto"] | null;
            seo: components["schemas"]["PublicSeoDto"];
        };
        PublishOrderDto: {
            /** @description 依新順序排列；已發布項目以公開 payload 建立新版本，未發布項目只更新草稿順序 */
            items: components["schemas"]["PublishOrderItemDto"][];
        };
        PublishOrderItemDto: {
            /** Format: uuid */
            id: string;
            /** @description 畫面載入時的 draftVersion；不一致回 409 EDIT_CONFLICT */
            expectedVersion: number;
        };
        PublishOrderResultDto: {
            /** @description 建立新公開版本的筆數 */
            publishedCount: number;
            /** @description 只更新草稿順序（未發布）的筆數 */
            draftOnlyCount: number;
            /** @description 依新順序 */
            items: components["schemas"]["ContentListItemDto"][];
        };
        ReadinessDto: {
            /** @enum {string} */
            status: "ok";
            /**
             * @description 資料庫連線
             * @enum {string}
             */
            database: "ok";
        };
        RescheduleAppointmentDto: {
            expectedVersion: number;
            /**
             * Format: uuid
             * @description 新的服務（可與原本相同）
             */
            serviceId: string;
            /**
             * Format: uuid
             * @description 新的第一個時段
             */
            slotId: string;
            /** @description 從 slotId 起連續占用的時段數，未提供時維持目前的時段數；規則同建立申請（服務需允許連續預約多個時段才可大於 1；服務已關閉此設定時，維持原服務可保持或縮短原本的長度，不能變長） */
            slotCount?: number;
            reason: string;
        };
        ResetPasswordDto: {
            /** @description 重設密碼信件連結 #token= 後的值 */
            token: string;
            /** Format: password */
            newPassword: string;
        };
        RestoreRevisionDto: {
            /** @description 畫面載入時的 draftVersion；不一致回 409 EDIT_CONFLICT */
            expectedVersion: number;
            /**
             * Format: uuid
             * @description 要還原為新工作草稿的版本
             */
            revisionId: string;
        };
        RichTextDocDto: {
            /** @enum {string} */
            type: "doc";
            content: components["schemas"]["RichTextNodeDto"][];
        };
        RichTextMarkAttrsDto: {
            /** @description https:、http:、mailto:、tel: 或站內 / 開頭路徑（不可 //） */
            href: string;
        };
        RichTextMarkDto: {
            /** @enum {string} */
            type: "bold" | "italic" | "link";
            /** @description 只有 link 需要 */
            attrs?: components["schemas"]["RichTextMarkAttrsDto"];
        };
        RichTextNodeAttrsDto: {
            /**
             * @description heading 層級
             * @enum {number}
             */
            level?: 2 | 3;
            /** @description orderedList 起始編號 */
            start?: number;
            /**
             * Format: uuid
             * @description mediaImage 的媒體 id
             */
            mediaId?: string;
            /** @description mediaImage 替代文字 */
            alt?: string;
            /** @description mediaImage 圖說 */
            caption?: string | null;
        };
        RichTextNodeDto: {
            /** @enum {string} */
            type: "paragraph" | "heading" | "text" | "bulletList" | "orderedList" | "listItem" | "hardBreak" | "mediaImage";
            attrs?: components["schemas"]["RichTextNodeAttrsDto"];
            content?: components["schemas"]["RichTextNodeDto"][];
            /** @description text 節點的文字 */
            text?: string;
            marks?: components["schemas"]["RichTextMarkDto"][];
        };
        SaveDraftDto: {
            /** @description 畫面載入時的 draftVersion；不一致回 409 EDIT_CONFLICT */
            expectedVersion: number;
            /** @description 完整草稿 payload；kind 須與路徑相同 */
            payload: components["schemas"]["HomePayloadDto"] | components["schemas"]["TemplePayloadDto"] | components["schemas"]["SiteSettingsPayloadDto"] | components["schemas"]["ServicePayloadDto"] | components["schemas"]["EventPayloadDto"] | components["schemas"]["DeityPayloadDto"] | components["schemas"]["PriestPayloadDto"];
            /** @description 只在從未發布前可修改 */
            slug?: string;
            /**
             * @description false：autosave，只更新工作草稿；true：明確儲存，另建立 checkpoint 版本。內容有變動時 draftVersion +1 並清除送審標記；沒有變動時不遞增也不清除
             * @default false
             */
            checkpoint: boolean;
        };
        SeoDto: {
            /** @description 空字串時由標題衍生 */
            title: string;
            /** @description 空字串時由摘要衍生 */
            description: string;
            /** @description 分享圖；null 時用站台預設 */
            ogImage: components["schemas"]["ImageRefDto"] | null;
        };
        ServiceOfferingDto: {
            /** @description 例如「造庫法事」；空白時官網不顯示這一格 */
            name: string;
            /** @description 可含換行；可為空字串 */
            description: string;
            /** @description 文字，例如「農曆每月初一、十五」；可為空字串 */
            when: string;
            /** @description 只是介紹文字；可為空字串 */
            fee: string;
            /** @description 項目照片 */
            image: components["schemas"]["ImageRefDto"] | null;
        };
        ServiceOfferingsDto: {
            /** @description 例如「其他補財庫法事」；空白時官網顯示「辦理項目」 */
            title: string;
            /** @description 在服務頁的位置：TOP 在服務資訊之前、BOTTOM 在服務資訊之後 */
            placement: components["schemas"]["ServiceOfferingsPlacement"];
            /** @description 一格一項，依陣列順序 */
            items: components["schemas"]["ServiceOfferingDto"][];
        };
        /**
         * @description 在服務頁的位置：TOP 在服務資訊之前、BOTTOM 在服務資訊之後
         * @enum {string}
         */
        ServiceOfferingsPlacement: "TOP" | "BOTTOM";
        ServicePayloadDto: {
            /**
             * @description 內容種類（discriminator） (enum property replaced by openapi-typescript)
             * @enum {string}
             */
            kind: "SERVICE";
            name: string;
            /** @description 1–2 個字的視覺符號 */
            mark: string;
            tagline: string;
            /** @description 服務介紹長文 */
            intro: components["schemas"]["RichTextDocDto"] | null;
            /** @description 節日與日期表；null 時官網不顯示 */
            schedule: components["schemas"]["ServiceScheduleDto"] | null;
            /** @description 一格一項的辦理項目；null 時官網不顯示 */
            offerings: components["schemas"]["ServiceOfferingsDto"] | null;
            /** @description 每項最多 100 字 */
            suitableFor: string[];
            /** @description 每項最多 100 字 */
            preparation: string[];
            /** @description 空字串表示未確認，官網顯示洽詢提示 */
            duration: string;
            /** @description 只是介紹文字；空字串表示未確認 */
            fee: string;
            /** @description 服務照片 */
            image: components["schemas"]["ImageRefDto"] | null;
            /** @description 公開順序，小的在前；經「發布排序」生效 */
            sortOrder: number;
            seo: components["schemas"]["SeoDto"];
        };
        ServiceScheduleDto: {
            /** @description 例如「丁未年 十個吉日」；可為空字串 */
            title: string;
            /** @description 可含換行；可為空字串 */
            note: string;
            /** @description 並排顯示的節日，依陣列順序 */
            groups: components["schemas"]["ServiceScheduleGroupDto"][];
            /** @description 可含換行；空字串時官網不顯示全年報名 */
            annualSignup: string;
        };
        ServiceScheduleGroupDto: {
            /** @description 例如「麒麟日」 */
            name: string;
            /** @description 例如「主旺男」；可為空字串 */
            audience: string;
            /** @description 例如「補文昌工作運」；可為空字串 */
            summary: string;
            /** @description 可含換行；可為空字串 */
            description: string;
            /** @description 辦理日期（台北曆日 YYYY-MM-DD）；官網依日期先後顯示 */
            dates: string[];
        };
        SiteAddressDto: {
            /** @description 縣市區，例如「台北市文山區」 */
            line1: string;
            /** @description 路街門牌，例如「景福街162號」 */
            line2: string;
            /** @description 例如「2樓」；沒有時為空字串 */
            floor: string;
        };
        SiteBookingWindowDto: {
            /**
             * @description 從今天起第幾天開始可預約（台北曆日）
             * @default 1
             */
            startOffsetDays: number;
            /**
             * @description 可預約的天數
             * @default 30
             */
            days: number;
        };
        SiteFacebookAccountDto: {
            /** @description 官網顯示在帳號旁的簡短說明，例如「南天宮」；可為空字串 */
            label: string;
            /** @description Facebook 粉絲專頁或個人檔案網址（https）；草稿可為空字串，發布時必填 */
            url: string;
        };
        SiteHeaderThemeDto: {
            /**
             * @description PAPER 米白（預設）、SAND 淺米、INK 深墨、VERMILION 朱紅、CUSTOM 自訂底色
             * @default PAPER
             */
            preset: components["schemas"]["HeaderThemePreset"];
            /** @description 自訂底色，例如「#3a2f2a」（小寫）；空字串表示未選；只有 preset 為 CUSTOM 時使用 */
            customColor: string;
        };
        SiteInstagramAccountDto: {
            /** @description 官網顯示在帳號旁的簡短說明，例如「南天宮」；可為空字串 */
            label: string;
            /** @description Instagram 帳號網址（https）；草稿可為空字串，發布時必填 */
            url: string;
        };
        SiteSeoDefaultsDto: {
            /** @description 首頁 title 與各頁標題後綴 */
            siteTitle: string;
            description: string;
            /** @description 預設分享圖 */
            ogImage: components["schemas"]["ImageRefDto"] | null;
        };
        SiteServicesBannerDto: {
            /** @description 橫幅照片；null 時服務項目頁不顯示橫幅，維持一般標題 */
            image: components["schemas"]["ImageRefDto"] | null;
            /** @description 可含換行；空字串時官網顯示預設說明 */
            text: string;
        };
        SiteSettingsPayloadDto: {
            /**
             * @description 內容種類（discriminator） (enum property replaced by openapi-typescript)
             * @enum {string}
             */
            kind: "SITE_SETTINGS";
            /** @description 例如「0965-393-245」 */
            phoneDisplay: string;
            /** @description 撥號用電話（tel: 連結），例如「+886965393245」；空字串表示未設定 */
            phoneTel: string;
            /** @description 官方 LINE（https 網址）；空字串表示未設定 */
            lineUrl: string;
            /** @description Instagram 帳號，依官網顯示順序；空陣列表示未設定 */
            instagramAccounts: components["schemas"]["SiteInstagramAccountDto"][];
            /** @description Facebook 帳號，依官網顯示順序；空陣列表示未設定 */
            facebookAccounts: components["schemas"]["SiteFacebookAccountDto"][];
            address: components["schemas"]["SiteAddressDto"];
            /** @description 地圖連結由此計算；不保存 iframe HTML */
            mapQuery: string;
            /** @description 空字串表示未確認 */
            mrt: string;
            /** @description 空字串表示未確認 */
            parking: string;
            /** @description 空字串表示未確認 */
            openingHours: string;
            seo: components["schemas"]["SiteSeoDefaultsDto"];
            /** @description 隱私告知；留空時官網顯示內建全文 */
            privacyNotice: components["schemas"]["RichTextDocDto"] | null;
            /** @description 預約表單顯示的告知文字 */
            bookingNotice: string;
            /** @description 公開預約窗口；預約流程讀已發布版本 */
            bookingWindow: components["schemas"]["SiteBookingWindowDto"];
            /** @description 官網頂端列配色（含手機版選單） */
            headerTheme: components["schemas"]["SiteHeaderThemeDto"];
            /** @description 服務項目頁最上方的橫幅 */
            servicesBanner: components["schemas"]["SiteServicesBannerDto"];
        };
        SlotActiveAppointmentDto: {
            /** Format: uuid */
            id: string;
            /** @description 預約編號 */
            reference: string;
            /** @description 服務對象姓名 */
            participantName: string;
            status: components["schemas"]["AppointmentStatus"];
            /** Format: uuid */
            serviceId: string;
            /** @description 服務目前名稱 */
            serviceName: string;
            /**
             * @description 這筆預約整段的開始（可能早於此時段）
             * @example 09:00
             */
            startTime: string;
            /**
             * @description 這筆預約整段的結束（可能晚於此時段）
             * @example 12:00
             */
            endTime: string;
            /** @description 這筆預約占用的連續時段數 */
            slotCount: number;
        };
        SlotActorDto: {
            /** Format: uuid */
            id: string;
            displayName: string;
        };
        SlotBatchItemDto: {
            /** @example 09:00 */
            startTime: string;
            /** @example 10:00 */
            endTime: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
            /** @description READY 預覽可建立；CREATED 已建立；CONFLICT 與既有時段、內部行程或本次其他時段重疊；INVALID 時間不正確或已過 */
            status: components["schemas"]["SlotCopyItemStatus"];
            /** @description 衝突或無法建立的原因 */
            message: string | null;
            /** @description 重疊的既有時段（含本次已建立的時段） */
            conflictSlotIds: string[];
            /** @description 重疊的內部行程 */
            conflictScheduleIds: string[];
            /**
             * Format: uuid
             * @description 建立的新時段（status = CREATED）
             */
            createdSlotId: string | null;
        };
        SlotBatchResultDto: {
            dryRun: boolean;
            /** @description 依開始時間排序 */
            items: components["schemas"]["SlotBatchItemDto"][];
            /** @description READY（預覽）或 CREATED 的筆數 */
            okCount: number;
            /** @description CONFLICT 與 INVALID 的筆數 */
            failedCount: number;
        };
        SlotBatchTimeDto: {
            /**
             * @description 台北時間 HH:mm
             * @example 09:00
             */
            startTime: string;
            /**
             * @description 台北時間 HH:mm，必須晚於開始
             * @example 10:00
             */
            endTime: string;
        };
        SlotBulkDeleteResultDto: {
            /** @description 已刪除的時段 */
            deletedIds: string[];
            /** @description 略過的時段與原因 */
            skipped: components["schemas"]["SlotBulkDeleteSkipDto"][];
        };
        SlotBulkDeleteSkipDto: {
            /** Format: uuid */
            id: string;
            /** @description NOT_FOUND 時段不存在；IN_USE 有預約紀錄，不能刪除 */
            reason: components["schemas"]["SlotBulkDeleteSkipReason"];
            /** @description 略過原因 */
            message: string;
        };
        /**
         * @description NOT_FOUND 時段不存在；IN_USE 有預約紀錄，不能刪除
         * @enum {string}
         */
        SlotBulkDeleteSkipReason: "NOT_FOUND" | "IN_USE";
        SlotCopyItemDto: {
            /** Format: uuid */
            sourceSlotId: string;
            /** Format: date */
            targetDate: string;
            /** @example 09:00 */
            startTime: string;
            /** @example 10:00 */
            endTime: string;
            /** Format: date-time */
            startsAt: string;
            /** Format: date-time */
            endsAt: string;
            /** @description READY 預覽可建立；CREATED 已建立；CONFLICT 與既有／本次其他時段重疊；INVALID 日期已過等無法建立 */
            status: components["schemas"]["SlotCopyItemStatus"];
            /** @description 衝突或無法建立的原因 */
            message: string | null;
            /** @description 重疊的既有時段 */
            conflictSlotIds: string[];
            /** @description 重疊的內部行程（沒有時為空陣列） */
            conflictScheduleIds: string[];
            /**
             * Format: uuid
             * @description 建立的新時段（status = CREATED）
             */
            createdSlotId: string | null;
        };
        /**
         * @description READY 預覽可建立；CREATED 已建立；CONFLICT 與既有／本次其他時段重疊；INVALID 日期已過等無法建立
         * @enum {string}
         */
        SlotCopyItemStatus: "READY" | "CREATED" | "CONFLICT" | "INVALID";
        SlotCopyResultDto: {
            dryRun: boolean;
            /** @description 依目標日期、開始時間排序 */
            items: components["schemas"]["SlotCopyItemDto"][];
            /** @description READY（預覽）或 CREATED 的筆數 */
            okCount: number;
            /** @description CONFLICT 與 INVALID 的筆數 */
            failedCount: number;
        };
        SlotServiceRefDto: {
            /** Format: uuid */
            id: string;
            code: string;
            /** @description 目前名稱 */
            name: string;
        };
        TemplePayloadDto: {
            /**
             * @description 內容種類（discriminator） (enum property replaced by openapi-typescript)
             * @enum {string}
             */
            kind: "TEMPLE";
            /** @description 完整宮名，例如「南天宮道士壇・禾光道室」 */
            name: string;
            /** @description 例如「南天宮」 */
            shortName: string;
            /** @description 例如「道士壇・禾光道室」 */
            subName: string;
            lineage: string;
            /** @description 每項最多 10 字 */
            principles: string[];
            /** @description 沿革 */
            history: components["schemas"]["RichTextDocDto"] | null;
            /** @description 宮內照片 */
            image: components["schemas"]["ImageRefDto"] | null;
            /**
             * Format: uuid
             * @description 主祀神明（分類 MAIN 的 DEITY id）；祖廟與奉祀數量由該神明取用
             */
            mainDeityId: string | null;
            seo: components["schemas"]["SeoDto"];
        };
        UnpublishContentDto: {
            /** @description 畫面載入時的 draftVersion；不一致回 409 EDIT_CONFLICT */
            expectedVersion: number;
            /** @description 下架用途與原因（寫入操作紀錄） */
            reason: string;
            /** @description SERVICE：已確認的未來有效預約數（見 impact）；少於目前數量時回 409 */
            confirmedActiveAppointments?: number;
        };
        UpdateAdminUserDto: {
            displayName?: string;
            role?: components["schemas"]["AdminRole"];
            /**
             * @description DISABLED 停用；ACTIVE 重新啟用（尚未設定密碼的帳號會回到 INVITED，需重新寄送邀請）
             * @enum {string}
             */
            status?: "ACTIVE" | "DISABLED";
        };
        UpdateAppointmentNotesDto: {
            expectedVersion: number;
            /** @description 空字串或 null 清除 */
            internalNote: string | null;
        };
        UpdateAppointmentStatusDto: {
            expectedVersion: number;
            status: components["schemas"]["AppointmentTargetStatus"];
            /** @description 取消、不受理必填 */
            reason?: string | null;
        };
        UpdateBookingServiceDto: {
            expectedVersion: number;
            /** @description 預約開關 */
            bookingEnabled?: boolean;
            /** @description 特殊日期服務 */
            specialDateOnly?: boolean;
            /** @description 可連續預約多個時段；關閉只影響新申請，既有的多時段預約保留 */
            allowMultiSlot?: boolean;
        };
        UpdateInternalScheduleDto: {
            /** @description 畫面載入時的版本；不一致回 409 EDIT_CONFLICT */
            expectedVersion: number;
            title?: string;
            /** @description 備註；空白或 null 清除 */
            note?: string | null;
            /**
             * Format: date
             * @description 台北日期
             */
            date?: string;
            /** @description 改為整天或指定時間；改為指定時間時需要起訖時間（本次送出或原本就有） */
            allDay?: boolean;
            /**
             * @description 台北時間 HH:mm；整天時忽略
             * @example 09:00
             */
            startTime?: string;
            /**
             * @description 台北時間 HH:mm；整天時忽略
             * @example 12:00
             */
            endTime?: string;
        };
        UpdateMediaDto: {
            /** @description 目前看到的版本；與伺服器不同時回 409 EDIT_CONFLICT */
            expectedVersion: number;
            title?: string;
            /** @description 空字串代表未分類（存為「未分類」） */
            category?: string;
            tags?: string[];
            defaultAlt?: string;
            focalX?: number;
            focalY?: number;
        };
        UpdateProfileDto: {
            displayName: string;
        };
        UpdateSlotDto: {
            expectedVersion: number;
            /**
             * Format: date
             * @description 改時間：台北日期；已有預約紀錄時不可修改
             */
            date?: string;
            /** @example 09:00 */
            startTime?: string;
            /** @example 10:00 */
            endTime?: string;
            /** @description 不可低於目前有效預約數 */
            capacity?: number;
            /** @description 關閉只停止新申請，既有預約保留 */
            isOpen?: boolean;
            /** @description 接受的服務（完整清單）；移除仍有有效預約的服務會被拒絕 */
            serviceIds?: string[];
            internalNote?: string | null;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    adminAppointmentsList: {
        parameters: {
            query?: {
                /** @description 頁碼，從 1 開始 */
                page?: number;
                /** @description 每頁筆數，預設 20、上限 100 */
                pageSize?: number;
                /** @description 預約（時段）台北日期起，含 */
                from?: string;
                /** @description 預約（時段）台北日期迄，含 */
                to?: string;
                status?: components["schemas"]["AppointmentStatus"];
                /** @description 目前服務 */
                serviceId?: string;
                /** @description 姓名、電話或預約編號（部分符合） */
                q?: string;
                /** @description true：只列等待超過 24 小時的待確認預約（以 createdAt 計算） */
                overdue?: boolean;
                /** @description 預設依預約時間；createdAt 為申請時間 */
                sort?: "startsAt" | "createdAt" | "updatedAt";
                order?: "asc" | "desc";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AppointmentListItemDto"][];
                        meta: components["schemas"]["PaginationMetaDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminAppointmentsExportCsv: {
        parameters: {
            query?: {
                /** @description 頁碼，從 1 開始 */
                page?: number;
                /** @description 每頁筆數，預設 20、上限 100 */
                pageSize?: number;
                /** @description 預約（時段）台北日期起，含 */
                from?: string;
                /** @description 預約（時段）台北日期迄，含 */
                to?: string;
                status?: components["schemas"]["AppointmentStatus"];
                /** @description 目前服務 */
                serviceId?: string;
                /** @description 姓名、電話或預約編號（部分符合） */
                q?: string;
                /** @description true：只列等待超過 24 小時的待確認預約（以 createdAt 計算） */
                overdue?: boolean;
                /** @description 預設依預約時間；createdAt 為申請時間 */
                sort?: "startsAt" | "createdAt" | "updatedAt";
                order?: "asc" | "desc";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description CSV 檔案 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminAppointmentsGet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AppointmentDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminAppointmentsErase: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EraseAppointmentDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AppointmentDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminAppointmentsLogs: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AppointmentLogDto"][];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminAppointmentsUpdateNotes: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateAppointmentNotesDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AppointmentDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminAppointmentsReschedule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RescheduleAppointmentDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AppointmentDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminAppointmentsUpdateStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateAppointmentStatusDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AppointmentDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    auditQueryList: {
        parameters: {
            query?: {
                /** @description 頁碼，從 1 開始 */
                page?: number;
                /** @description 每頁筆數，預設 20、上限 100 */
                pageSize?: number;
                /** @description 紀錄類型 */
                category?: components["schemas"]["AuditCategory"];
                /** @description 對象種類，例如 appointment、content_entry */
                resourceType?: string;
                /** @description 對象 ID */
                resourceId?: string;
                /** @description 操作者帳號 ID；system 代表系統或民眾（沒有後台操作者） */
                actorId?: string;
                /** @description 起日（台北，YYYY-MM-DD，含當日） */
                dateFrom?: string;
                /** @description 迄日（台北，YYYY-MM-DD，含當日） */
                dateTo?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AuditLogDto"][];
                        meta: components["schemas"]["PaginationMetaDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    auditQueryActors: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AuditActorDto"][];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    bookingServicesList: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["BookingServiceDto"][];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    bookingServicesGet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["BookingServiceDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    bookingServicesUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateBookingServiceDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["BookingServiceDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminList: {
        parameters: {
            query?: {
                /** @description 頁碼，從 1 開始 */
                page?: number;
                /** @description 每頁筆數，預設 20、上限 100 */
                pageSize?: number;
                /** @description 名稱／標題或 slug 關鍵字 */
                q?: string;
                /** @description 公開狀態 */
                status?: "PUBLISHED" | "UNPUBLISHED";
                /** @description true：只看有未發布變更（草稿與公開版本不同或從未發布） */
                hasUnpublishedChanges?: boolean;
                /** @description true：只看待審（送審版本即目前草稿） */
                pendingReview?: boolean;
                /** @description false（預設）：不含封存；true：只看封存 */
                archived?: boolean;
                /** @description 神明分類（DEITY） */
                category?: components["schemas"]["DeityCategory"];
                /** @description 活動日期起（EVENT，草稿日期） */
                dateFrom?: string;
                /** @description 活動日期迄（EVENT，含當日） */
                dateTo?: string;
                /** @description 預設：活動依日期新到舊，其他依草稿順序 */
                sort?: "order" | "updatedAt" | "title" | "date";
                order?: "asc" | "desc";
            };
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentListItemDto"][];
                        meta: components["schemas"]["PaginationMetaDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminCreate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateContentDto"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminPublishOrder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishOrderDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublishOrderResultDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminRemove: {
        parameters: {
            query: {
                /** @description 畫面載入時的 draftVersion；不一致回 409 EDIT_CONFLICT */
                expectedVersion: number;
            };
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已永久刪除 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminArchive: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ArchiveContentDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminSaveDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveDraftDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminDuplicate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminImpact: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentImpactDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminPreviewEntry: {
        parameters: {
            query?: {
                /** @description 預覽保留版本；省略為工作草稿 */
                revisionId?: string;
            };
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentPreviewDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminPublish: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExpectedVersionDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentPublishResultDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 發布前檢查未通過（PUBLISH_BLOCKED，fieldErrors 與 error.issues 列出問題） */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminPublishCheck: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentPublishCheckDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminRestore: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RestoreRevisionDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminRevisions: {
        parameters: {
            query?: {
                /** @description 頁碼，從 1 開始 */
                page?: number;
                /** @description 每頁筆數，預設 20、上限 100 */
                pageSize?: number;
            };
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentRevisionListItemDto"][];
                        meta: components["schemas"]["PaginationMetaDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentRevisionDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminSubmit: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExpectedVersionDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminUnarchive: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExpectedVersionDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentAdminUnpublish: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 內容種類；也接受小寫與連字號寫法（service、site-settings） */
                kind: components["schemas"]["ContentKind"];
                /** @description 內容 id（UUID）；HOME／TEMPLE／SITE_SETTINGS 也可用 singleton */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UnpublishContentDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ContentEntryDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突：EDIT_CONFLICT（附 error.current）、CONTENT_IN_USE（附 error.references）、INVALID_TRANSITION、CONFLICT（SERVICE 未確認的未來預約，附 error.futureActiveAppointments） */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    dashboardGet: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["DashboardDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    internalSchedulesList: {
        parameters: {
            query: {
                /** @description 台北日期起（含） */
                from: string;
                /** @description 台北日期迄（含）；區間最長 93 天 */
                to: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["InternalScheduleDto"][];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    internalSchedulesCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInternalScheduleDto"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["InternalScheduleDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    internalSchedulesGet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["InternalScheduleDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    internalSchedulesRemove: {
        parameters: {
            query: {
                /** @description 畫面載入時的版本；不一致回 409 EDIT_CONFLICT */
                expectedVersion: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已刪除 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    internalSchedulesUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateInternalScheduleDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["InternalScheduleDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    maintenanceRunsList: {
        parameters: {
            query?: {
                /** @description 頁碼，從 1 開始 */
                page?: number;
                /** @description 每頁筆數，預設 20、上限 100 */
                pageSize?: number;
                /** @description 作業種類 */
                kind?: components["schemas"]["MaintenanceKind"];
                /** @description 作業結果 */
                status?: components["schemas"]["MaintenanceStatus"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MaintenanceRunDto"][];
                        meta: components["schemas"]["PaginationMetaDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaList: {
        parameters: {
            query?: {
                /** @description 頁碼，從 1 開始 */
                page?: number;
                /** @description 每頁筆數，預設 20、上限 100 */
                pageSize?: number;
                /** @description 搜尋名稱或原檔名 */
                q?: string;
                /** @description 分類（完全相符；「未分類」也包含沒有分類的舊資料） */
                category?: string;
                /** @description 標籤（完全相符） */
                tag?: string;
                status?: components["schemas"]["MediaStatus"];
                /** @description IN_USE：使用中；UNUSED：未引用 */
                usage?: components["schemas"]["MediaUsageFilter"];
                /** @description true：只列回收桶；省略或 false：只列未回收 */
                trashed?: "true" | "false";
                sort?: components["schemas"]["MediaSortKey"];
                order?: "asc" | "desc";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaListItemDto"][];
                        meta: components["schemas"]["PaginationMetaDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaUpload: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    file: string;
                    /** @description 分類（選填）；省略時為「未分類」 */
                    category?: string;
                };
            };
        };
        responses: {
            /** @description 相同檔案已存在，回傳既有媒體 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaUploadResultDto"];
                    };
                };
            };
            /** @description 已建立 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaUploadResultDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 內容過大（PAYLOAD_TOO_LARGE） */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaFacets: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaFacetsDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaPurge: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已永久刪除 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateMediaDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaOriginal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 原檔 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/jpeg": string;
                    "image/png": string;
                    "image/webp": string;
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/jpeg": components["schemas"]["ErrorResponseDto"];
                    "image/png": components["schemas"]["ErrorResponseDto"];
                    "image/webp": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/jpeg": components["schemas"]["ErrorResponseDto"];
                    "image/png": components["schemas"]["ErrorResponseDto"];
                    "image/webp": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaRestore: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaRetry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaTrash: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminMediaUsages: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["MediaUsageDto"][];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminSlotsList: {
        parameters: {
            query: {
                /** @description 台北日期起（含） */
                from: string;
                /** @description 台北日期迄（含）；區間最長 93 天 */
                to: string;
                /** @description 只列接受此服務的時段 */
                serviceId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminSlotDto"][];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminSlotsCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateSlotDto"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminSlotDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminSlotsBatch: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BatchCreateSlotsDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["SlotBatchResultDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminSlotsBulkDelete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BulkDeleteSlotsDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["SlotBulkDeleteResultDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminSlotsCopy: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CopySlotsDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["SlotCopyResultDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminSlotsGet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminSlotDetailDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminSlotsRemove: {
        parameters: {
            query: {
                /** @description 畫面載入時的版本；不一致回 409 EDIT_CONFLICT */
                expectedVersion: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已刪除 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminSlotsUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSlotDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminSlotDetailDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminUsersList: {
        parameters: {
            query?: {
                /** @description 頁碼，從 1 開始 */
                page?: number;
                /** @description 每頁筆數，預設 20、上限 100 */
                pageSize?: number;
                /** @description 搜尋顯示名稱或電子郵件（部分符合） */
                q?: string;
                role?: components["schemas"]["AdminRole"];
                status?: components["schemas"]["AdminStatus"];
                /** @description 省略時依建立時間新到舊 */
                sort?: "createdAt" | "updatedAt" | "displayName" | "email";
                /** @description 指定 sort 時預設 asc */
                order?: "asc" | "desc";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminUserDto"][];
                        meta: components["schemas"]["PaginationMetaDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminUsersInvite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InviteAdminUserDto"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminUserDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 請求過於頻繁（RATE_LIMITED） */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminUsersGet: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminUserDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminUsersUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateAdminUserDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminUserDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminUsersResendInvite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AdminUserDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 請求過於頻繁（RATE_LIMITED） */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    adminUsersRevokeSessions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已撤銷 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    publicAppointmentsCreate: {
        parameters: {
            query?: never;
            header: {
                /** @description 同一次提交的 UUID */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateAppointmentDto"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AppointmentReceiptDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 請求過於頻繁（RATE_LIMITED） */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    accountAcceptInvite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AcceptInviteDto"];
            };
        };
        responses: {
            /** @description 帳號已啟用，請以新密碼登入 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 請求過於頻繁（RATE_LIMITED） */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    accountChangePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangePasswordDto"];
            };
        };
        responses: {
            /** @description 已變更密碼並登出 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 請求過於頻繁（RATE_LIMITED） */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    authGetCsrfToken: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["CsrfTokenDto"];
                    };
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    accountForgotPassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ForgotPasswordDto"];
            };
        };
        responses: {
            /** @description 成功 */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AcceptedMessageDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 請求過於頻繁（RATE_LIMITED） */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    authLogin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["LoginResultDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 請求過於頻繁（RATE_LIMITED） */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    authLogout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已登出 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    authLogoutAll: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已登出所有裝置 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    authMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AuthUserDto"];
                    };
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    accountUpdateMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateProfileDto"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["AuthUserDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 未登入或登入已失效（UNAUTHENTICATED） */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    accountResetPassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResetPasswordDto"];
            };
        };
        responses: {
            /** @description 已設定新密碼，請重新登入 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 權限不足（FORBIDDEN）或 CSRF 驗證失敗（CSRF_INVALID） */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 請求過於頻繁（RATE_LIMITED） */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    healthLive: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["LivenessDto"];
                    };
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    healthReady: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["ReadinessDto"];
                    };
                };
            };
            /** @description 錯誤 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentPublicDeities: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicDeitiesDto"];
                    };
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentPublicEvents: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicEventListDto"];
                    };
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentPublicEvent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicEventDetailDto"];
                    };
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentPublicPriests: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicPriestDto"][];
                    };
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentPublicServices: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicServiceSummaryDto"][];
                    };
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentPublicService: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicServiceDetailDto"];
                    };
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    contentPublicSite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicSiteDto"];
                    };
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    publicSlotsList: {
        parameters: {
            query: {
                /** @description booking_services.id（/public/services 的 booking.serviceId） */
                serviceId: string;
                /** @description 台北日期起（含），預設為預約窗口起日；超出窗口的部分不回傳 */
                from?: string;
                /** @description 台北日期迄（含），預設為預約窗口迄日 */
                to?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: components["schemas"]["PublicSlotsDto"];
                    };
                };
            };
            /** @description 輸入資料有誤（VALIDATION_ERROR） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 找不到資料（NOT_FOUND） */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 與目前狀態衝突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 錯誤（格式見 ErrorResponseDto） */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
}
