import { useState, type FormEvent } from 'react'
import { textLength } from '../../../lib/textLength'
import { useRefreshAppointment, useUpdateAppointmentNotes } from '../../../hooks/admin/booking/useAppointments'
import type { AppointmentDetail } from '../../../hooks/admin/booking/types'
import FormField from '../ui/FormField'
import SaveStatus from '../ui/SaveStatus'
import { useToast } from '../ui/useToast'
import { useUnsavedChangesPrompt } from '../ui/useUnsavedChangesPrompt'
import { bookingErrorMessage, isStaleError } from './bookingErrors'
import { INTERNAL_NOTE_MAX } from './labels'

interface Props {
  appointment: AppointmentDetail
}

/**
 * 內部備註（只有後台看得到）。儲存時帶 version：
 * 他人已更新時不覆寫，保留自己的輸入並顯示伺服器上的最新內容，由使用者決定如何合併。
 */
export default function InternalNoteForm({ appointment }: Props) {
  const toast = useToast()
  const saved = appointment.internalNote ?? ''
  const [text, setText] = useState(saved)
  const [base, setBase] = useState({ version: appointment.version, note: saved })
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mutation = useUpdateAppointmentNotes(appointment.id)
  const refresh = useRefreshAppointment(appointment.id)

  // 其他操作（確認、改期）更新了 version：沒有未儲存的修改時直接跟上最新內容
  const dirty = text !== base.note
  if (appointment.version !== base.version && !conflict) {
    if (!dirty) setText(saved)
    setBase({ version: appointment.version, note: dirty ? base.note : saved })
  }
  const serverChangedWhileEditing = dirty && saved !== base.note
  // 字數與後端相同（emoji 算 1 字，見 lib/textLength）；檢查與字數提示用同一個值
  const length = textLength(text.trim())

  const { dialog } = useUnsavedChangesPrompt(dirty)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (mutation.isPending) return
    if (length > INTERNAL_NOTE_MAX) {
      setError(`內部備註請在 ${INTERNAL_NOTE_MAX} 字以內`)
      return
    }
    setError(null)
    mutation.mutate(
      { expectedVersion: appointment.version, internalNote: text.trim() },
      {
        onSuccess: (detail) => {
          const note = detail.internalNote ?? ''
          setText(note)
          setBase({ version: detail.version, note })
          setConflict(false)
          toast.success('已儲存內部備註')
        },
        onError: (err) => {
          if (isStaleError(err)) {
            setConflict(true)
            void refresh()
          }
        },
      },
    )
  }

  function adoptLatest() {
    setText(saved)
    setBase({ version: appointment.version, note: saved })
    setConflict(false)
    mutation.reset()
  }

  const state = mutation.isPending ? 'saving' : mutation.isError && !conflict ? 'failed' : dirty ? 'unsaved' : 'saved'

  return (
    <form onSubmit={submit} noValidate>
      <FormField
        label="內部備註"
        description="只有後台看得到，例如聯繫紀錄、特殊需求。不會通知民眾。"
        error={error ?? undefined}
        count={{ value: length, max: INTERNAL_NOTE_MAX }}
      >
        {(control) => (
          <textarea
            {...control}
            rows={4}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              if (error) setError(null)
            }}
            className="field resize-y"
          />
        )}
      </FormField>

      {(conflict || serverChangedWhileEditing) && (
        <div role="alert" className="mt-3 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          <p className="font-medium text-ink">其他人剛更新了這筆預約，您的修改尚未儲存。</p>
          <p className="mt-1">伺服器上目前的內部備註：</p>
          <p className="mt-1 whitespace-pre-wrap break-words bg-white px-3 py-2 text-ink">{saved || '（空白）'}</p>
          <p className="mt-2">您的內容仍保留在欄位中，可複製需要的部分後改用最新內容，或確認無誤後再按一次儲存。</p>
          <button type="button" onClick={adoptLatest} className="btn btn-outline btn-sm mt-3">
            改用最新內容
          </button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <SaveStatus state={state} errorMessage={mutation.isError && !conflict ? bookingErrorMessage(mutation.error) : undefined} />
        <button type="submit" disabled={mutation.isPending || !dirty} className="btn btn-primary btn-sm">
          儲存備註
        </button>
      </div>
      {dialog}
    </form>
  )
}
