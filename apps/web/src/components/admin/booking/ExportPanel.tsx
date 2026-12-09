import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { getErrorMessage } from '../../../lib/api/errors'
import { EXPORT_MAX_ROWS, exportAppointmentsCsv } from '../../../hooks/admin/booking/api'
import ConfirmDialog from '../ui/ConfirmDialog'
import { useToast } from '../ui/useToast'
import { saveFile } from './downloadFile'

interface Props {
  /** 目前篩選的文字描述（例如「狀態：待確認」） */
  scope: string[]
  /** 傳給匯出端點的篩選與排序（不含分頁） */
  query: Record<string, string | number>
  /** 目前篩選的總筆數；列表尚未載入時為 undefined */
  total: number | undefined
}

/**
 * 主管匯出 CSV：先顯示匯出範圍、筆數與上限，確認後才下載。
 * 檔案含個資；匯出動作由 API 寫入操作紀錄。超過上限時請縮小篩選範圍。
 */
export default function ExportPanel({ scope, query, total }: Props) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const exporter = useMutation({
    mutationFn: () => exportAppointmentsCsv(query),
    onSuccess: (file) => {
      saveFile(file)
      setOpen(false)
      toast.success('已匯出 CSV', file.filename)
    },
  })
  const overLimit = total !== undefined && total > EXPORT_MAX_ROWS
  const empty = total === 0

  return (
    <section aria-labelledby="export-title" className="mb-6 flex flex-col gap-3 border border-line px-4 py-4 md:flex-row md:items-center md:justify-between md:px-5">
      <div className="min-w-0">
        <h2 id="export-title" className="font-sans text-base font-medium tracking-normal">
          匯出 CSV（主管）
        </h2>
        <p className="mt-1 text-[0.9375rem] text-ink-soft">
          範圍：{scope.length > 0 ? scope.join('；') : '全部預約'}
          {total !== undefined && `，共 ${total} 筆`}。單次上限 {EXPORT_MAX_ROWS} 筆。
        </p>
        {overLimit && <p className="mt-1 text-[0.9375rem] text-vermilion">超過單次匯出上限，請縮小日期或狀態範圍後再匯出。</p>}
      </div>
      <button
        type="button"
        onClick={() => {
          exporter.reset()
          setOpen(true)
        }}
        disabled={total === undefined || overLimit || empty}
        className="btn btn-outline btn-sm shrink-0"
      >
        <Download size={16} aria-hidden="true" />
        匯出 CSV
      </button>

      <ConfirmDialog
        open={open}
        title="匯出預約資料"
        description={
          <div className="space-y-2">
            <p>
              將依目前篩選匯出 {total ?? 0} 筆預約（{scope.length > 0 ? scope.join('；') : '全部預約'}）。
            </p>
            <p>檔案包含姓名、電話等個人資料，請妥善保管、用畢刪除。匯出會記錄在操作紀錄。</p>
          </div>
        }
        confirmLabel="下載 CSV"
        pending={exporter.isPending}
        error={exporter.isError ? getErrorMessage(exporter.error) : undefined}
        onConfirm={() => exporter.mutate()}
        onCancel={() => setOpen(false)}
      />
    </section>
  )
}
