import type { ReactNode } from 'react'
import { DatabaseBackup, HardDriveDownload, ImagePlus } from 'lucide-react'

/** 指令自動換行：三欄並排或手機寬度時不必橫向捲動就能看到完整指令 */
function Command({ children }: { children: string }) {
  return (
    <pre className="mt-2 rounded-[2px] border border-line bg-paper-2 px-3 py-2 text-[0.875rem] leading-6 break-all whitespace-pre-wrap">
      <code>{children}</code>
    </pre>
  )
}

function GuideItem({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="border border-line bg-paper px-5 py-5">
      <h3 className="flex items-center gap-2 font-serif text-lg font-semibold tracking-[0.04em]">
        <span aria-hidden="true" className="text-vermilion">
          {icon}
        </span>
        {title}
      </h3>
      <div className="mt-2 grid gap-2 text-ink-soft">{children}</div>
    </li>
  )
}

/**
 * 備份、還原與素材匯入的操作說明。實際作業只能在伺服器所在電腦以本機指令執行，
 * 網頁不提供執行按鈕，也不接受任何指令或檔案路徑。
 */
export default function MaintenanceGuide() {
  return (
    <section aria-labelledby="maintenance-guide" className="mt-10">
      <h2 id="maintenance-guide" className="text-xl tracking-[0.06em]">
        操作說明
      </h2>
      <p className="mt-2 max-w-[48em] text-ink-soft">
        以下指令請由具主管權限的維護者在網站主機（專案根目錄）的終端機執行，執行前需先啟動 Docker 的資料庫（npm run infra:up）。
        網頁不提供執行備份或還原的按鈕。
      </p>
      <ol className="mt-4 grid gap-4 lg:grid-cols-3">
        <GuideItem icon={<DatabaseBackup size={20} />} title="備份">
          <Command>npm run backup -- --output storage/backups/名稱</Command>
          <p>資料夾必須在備份目錄底下且尚未存在，不會覆寫既有備份；省略 --output 時以日期時間命名。</p>
          <p>
            內容包含資料庫快照、照片原檔與縮圖，以及逐檔 SHA-256 的 manifest；不含登入 Session、SMTP 或 Session 密鑰。備份期間會暫停媒體的永久刪除。
          </p>
          <p>完成後會逐檔校驗；失敗時不留下資料夾，紀錄會標示為失敗、不會列為可用備份。</p>
        </GuideItem>
        <GuideItem icon={<HardDriveDownload size={20} />} title="還原">
          <Command>npm run restore -- --input storage/backups/名稱</Command>
          <p>會先校驗 manifest 與每個檔案、確認版本相容，並顯示目標資料庫與媒體目錄；需輸入目標資料庫名稱才會覆寫。</p>
          <p>覆寫前自動把目前狀態備份成 pre-restore-日期時間。還原後所有人都會被登出，尚未使用的邀請與重設密碼連結會失效。</p>
          <p>建議先停止網站 API 再還原。自動化流程可加上 --confirm-target 目標資料庫名稱。</p>
        </GuideItem>
        <GuideItem icon={<ImagePlus size={20} />} title="素材匯入">
          <Command>npm run media:import -- --manifest assets/photo-index.csv</Command>
          <p>依清單逐檔校驗大小與 SHA-256 後匯入照片；相同內容會判為重複而略過，不會修改來源檔案。</p>
        </GuideItem>
      </ol>
    </section>
  )
}
