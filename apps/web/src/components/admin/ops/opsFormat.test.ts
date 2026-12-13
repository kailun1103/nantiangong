import { describe, expect, it } from 'vitest'
import { actionLabel, contentFieldLabel, describeChanges, fieldLabel, formatAuditValue, resourceHref, shortId } from './auditFormat'
import { describeSummary, formatDuration, restoreCommand, runStatus } from './maintenanceFormat'

describe('操作紀錄格式', () => {
  it('動作標籤：已知動作、領域＋動詞組合、未知保留原文', () => {
    expect(actionLabel('content.published')).toBe('發布')
    expect(actionLabel('content.deleted')).toBe('永久刪除內容')
    expect(actionLabel('appointment.rescheduled')).toBe('預約改期')
    expect(actionLabel('slot.deleted')).toBe('刪除時段')
    expect(actionLabel('media.archived')).toBe('媒體封存')
    expect(actionLabel('mystery.done')).toBe('mystery.done')
  })

  it('時間以台北顯示（測試環境刻意在洛杉磯時區）', () => {
    expect(formatAuditValue('2026-12-08T16:30:00.000Z')).toBe('2026/12/09（三）00:30')
    expect(formatAuditValue('2027-01-10T02:00:00+00:00')).toBe('2027/01/10（日）10:00')
    expect(formatAuditValue({ startsAt: '2027-01-10T02:00:00+00:00', endsAt: '2027-01-10T03:00:00+00:00' })).toBe(
      '2027/01/10（日）10:00–11:00',
    )
  })

  it('變更內容轉成「欄位：前 → 後」並翻譯代碼', () => {
    expect(
      describeChanges({ status: { from: 'PENDING', to: 'CONFIRMED' }, reason: '信眾來電', trashedAt: { from: null, to: '2026-12-08T16:00:00Z' } }),
    ).toEqual([
      { key: 'status', label: '狀態', from: '待確認', to: '已確認' },
      { key: 'reason', label: '原因', value: '信眾來電' },
      { key: 'trashedAt', label: '移入回收桶時間', from: '（無）', to: '2026/12/09（三）00:00' },
    ])
    expect(describeChanges(null)).toEqual([])
    expect(formatAuditValue(['a', 'b'])).toBe('a、b')
  })

  it('服務欄位的 id／代碼換成服務名稱，其他欄位不受影響', () => {
    const names = new Map([
      ['2b699097-d4b1-4bf8-8f94-e0041f53a7d8', '補運祭改'],
      ['buyun-jigai', '補運祭改'],
      ['mingpan', '命盤論事'],
    ])
    expect(
      describeChanges(
        {
          service: { from: null, to: 'mingpan' },
          serviceIds: { from: null, to: ['2b699097-d4b1-4bf8-8f94-e0041f53a7d8', 'unknown-id'] },
          name: 'mingpan',
        },
        names,
      ),
    ).toEqual([
      { key: 'service', label: '服務', from: '（無）', to: '命盤論事' },
      { key: 'serviceIds', label: '接受服務', from: '（無）', to: '補運祭改、unknown-id' },
      { key: 'name', label: '名稱', value: 'mingpan' },
    ])
    expect(formatAuditValue(true)).toBe('是')
  })

  it('內容紀錄：內容種類、版本與修改欄位都用中文，不露出程式名稱', () => {
    expect(
      describeChanges({
        kind: 'EVENT',
        slug: 'spring-rite',
        title: '春季法會',
        sourceId: '2b699097-d4b1-4bf8-8f94-e0041f53a7d8',
        draftVersion: { from: 3, to: 4 },
        publishedRevisionNo: { from: 2, to: null },
        fields: ['title', 'summary', 'name', 'seo', 'mysteryA', 'mysteryB'],
      }),
    ).toEqual([
      { key: 'kind', label: '內容種類', value: '法會活動' },
      { key: 'slug', label: '網址代稱', value: 'spring-rite' },
      { key: 'title', label: '名稱', value: '春季法會' },
      { key: 'sourceId', label: '複製來源', value: '2b699097' },
      { key: 'draftVersion', label: '草稿版本', from: '3', to: '4' },
      { key: 'publishedRevisionNo', label: '公開版本', from: '2', to: '（無）' },
      // 各種內容叫法不同的欄位（name、seo）用通用名稱；沒有標籤的欄位合併成一個「其他欄位」
      { key: 'fields', label: '修改的欄位', value: '標題、摘要、名稱、SEO、其他欄位' },
    ])
    for (const kind of ['SERVICE', 'DEITY', 'PRIEST', 'HOME', 'TEMPLE', 'SITE_SETTINGS']) {
      expect(formatAuditValue(kind)).not.toBe(kind)
    }
    expect(contentFieldLabel('registrationLink')).toBe('報名連結')
    expect(contentFieldLabel('image')).toBe('照片')
  })

  it('預約匯出：篩選條件逐項翻譯（含服務名稱、排序），不會被誤當成「起 → 迄」', () => {
    const names = new Map([['2b699097-d4b1-4bf8-8f94-e0041f53a7d8', '補運祭改']])
    expect(
      describeChanges(
        {
          filters: {
            from: '2026-12-01',
            to: null,
            status: 'PENDING',
            serviceId: '2b699097-d4b1-4bf8-8f94-e0041f53a7d8',
            overdue: false,
            hasKeyword: true,
            sort: 'createdAt',
            order: 'desc',
          },
          count: 3,
        },
        names,
      ),
    ).toEqual([
      {
        key: 'filters',
        label: '篩選條件',
        value: '起日：2026-12-01；迄日：（無）；狀態：待確認；服務：補運祭改；只看等待逾 24 小時：否；含關鍵字搜尋：是；排序欄位：申請時間；排序方向：由新到舊',
      },
      { key: 'count', label: '筆數', value: '3' },
    ])
  })

  it('媒體與時段：技術值精簡（雜湊不顯示、ID 清單只顯示個數、大小換單位），錯誤代碼翻成中文', () => {
    expect(
      describeChanges({
        originalFilename: { from: null, to: 'IMG_0001.jpg' },
        sha256: { from: null, to: 'abc123' },
        bytes: { from: null, to: 2048 },
        mime: { from: null, to: 'image/jpeg' },
        focalX: { from: 0.5, to: 0.3 },
      }),
    ).toEqual([
      { key: 'originalFilename', label: '原檔名', from: '（無）', to: 'IMG_0001.jpg' },
      { key: 'bytes', label: '檔案大小', from: '（無）', to: '2.0 KB' },
      { key: 'mime', label: '檔案格式', from: '（無）', to: 'image/jpeg' },
      { key: 'focalX', label: '焦點位置（左右）', from: '0.5', to: '0.3' },
    ])
    expect(describeChanges({ reason: { from: null, to: 'INVALID_TRANSITION' }, storageKeys: { from: ['a', 'b', 'c'], to: null } })).toEqual([
      { key: 'reason', label: '原因', from: '（無）', to: '目前狀態不能執行此操作' },
      { key: 'storageKeys', label: '儲存的檔案', from: '3 個', to: '（無）' },
    ])
    expect(describeChanges({ sourceSlotIds: ['s1', 's2'], targetDates: ['2026-12-21'], failedCount: 0, durationMs: 1500 })).toEqual([
      { key: 'sourceSlotIds', label: '來源時段', value: '2 個' },
      { key: 'targetDates', label: '複製到的日期', value: '2026-12-21' },
      { key: 'failedCount', label: '未建立筆數', value: '0' },
      { key: 'durationMs', label: '耗時', value: '1.5 秒' },
    ])
  })

  it('沒有標籤的欄位顯示通用名稱，不露出程式名稱', () => {
    expect(fieldLabel('someNewField')).toBe('其他欄位')
    expect(describeChanges({ someNewField: 'x' })).toEqual([{ key: 'someNewField', label: '其他欄位', value: 'x' }])
    expect(formatAuditValue({ key: 'home', source: 'db:seed' })).toBe('內建項目代號：home；來源：系統初始資料')
  })

  it('對象的短 ID 與後台連結', () => {
    const id = '4fa6a1af-e0d4-4142-b971-3a102518ee0d'
    expect(shortId(id)).toBe('4fa6a1af')
    expect(shortId('c-1')).toBe('c-1')
    expect(resourceHref('appointment', id)).toBe(`/admin/appointments/${id}`)
    expect(resourceHref('media_asset', id)).toBe(`/admin/media/${id}`)
    expect(resourceHref('content_entry', id)).toBeNull()
    expect(resourceHref('appointment', 'not-uuid')).toBeNull()
  })
})

describe('維護紀錄格式', () => {
  it('狀態：執行中但已中斷要明確標示', () => {
    expect(runStatus({ status: 'RUNNING', interrupted: false }).label).toBe('執行中')
    expect(runStatus({ status: 'RUNNING', interrupted: true })).toEqual({ label: '已中斷', tone: 'danger' })
    expect(runStatus({ status: 'FAILED', interrupted: false }).label).toBe('失敗')
  })

  it('摘要與耗時', () => {
    expect(describeSummary({ fileCount: 3, totalBytes: 2048, latestMigration: 'm1', counts: { a: 1 } })).toEqual([
      { key: 'fileCount', label: '檔案數', value: '3' },
      { key: 'totalBytes', label: '大小', value: '2.0 KB' },
      { key: 'latestMigration', label: '資料庫版本', value: 'm1' },
    ])
    expect(formatDuration(null)).toBe('—')
    expect(formatDuration(1500)).toBe('1.5 秒')
    expect(formatDuration(125_000)).toBe('2 分 5 秒')
  })

  it('還原失敗或中斷的摘要：標示資料庫是否已被覆寫，並列出還原前備份', () => {
    // 資料庫已覆寫之後才失敗：要讓管理者一眼看出資料已經換成備份內容
    expect(describeSummary({ backupName: 'b1', safetyBackupName: 'pre-restore-20261212-100000', databaseRestored: true })).toEqual([
      { key: 'databaseRestored', label: '資料庫已還原', value: '是（已換成備份的內容）' },
      { key: 'safetyBackupName', label: '還原前備份', value: 'pre-restore-20261212-100000' },
    ])
    // 覆寫前就失敗或中斷：資料庫維持原狀
    expect(describeSummary({ backupName: 'b1', safetyBackupName: null, databaseRestored: false })).toEqual([
      { key: 'databaseRestored', label: '資料庫已還原', value: '否（維持還原前的資料）' },
    ])
    // 不是布林值就不顯示（舊紀錄或其他作業）
    expect(describeSummary({ databaseRestored: 'yes' })).toEqual([])
  })

  it('還原指令：路徑含空白時加引號', () => {
    expect(restoreCommand({ backupPath: 'storage/backups/a' })).toBe('npm run restore -- --input storage/backups/a')
    expect(restoreCommand({ backupPath: 'D:\\my backups\\a' })).toBe('npm run restore -- --input "D:\\my backups\\a"')
    expect(restoreCommand({ backupPath: null })).toBeNull()
  })
})
