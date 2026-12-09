import { useState, type FormEvent } from 'react'
import FormField from '../../ui/FormField'
import ModalDialog from '../ui/ModalDialog'
import { describeHrefProblem } from '../../../../lib/rich-text-editor/allowlist'

interface Props {
  open: boolean
  /** 游標所在的既有連結 */
  initialHref: string
  /** 沒有選取文字時需要輸入顯示文字 */
  needsText: boolean
  onApply: (href: string, text: string) => void
  onRemove: () => void
  onClose: () => void
}

/** 長文連結：只接受 https／http／mailto／tel 與站內路徑 */
export default function LinkDialog({ open, ...props }: Props) {
  return (
    <ModalDialog open={open} title={props.initialHref ? '編輯連結' : '加入連結'} onClose={props.onClose}>
      {open && <LinkForm {...props} />}
    </ModalDialog>
  )
}

function LinkForm({ initialHref, needsText, onApply, onRemove, onClose }: Omit<Props, 'open'>) {
  const [href, setHref] = useState(initialHref)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [textError, setTextError] = useState<string | null>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    // 外層編輯器表單不應收到這次送出
    e.stopPropagation()
    const problem = describeHrefProblem(href)
    setError(problem)
    const missingText = needsText && !text.trim() ? '請輸入連結文字' : null
    setTextError(missingText)
    if (problem || missingText) return
    onApply(href.trim(), text.trim())
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <FormField
        label="連結網址"
        required
        error={error ?? undefined}
        description="https:// 或 http:// 網址、mailto:電子郵件、tel:電話，或以 / 開頭的站內路徑（例如 /services）。"
      >
        {(control) => (
          <input
            {...control}
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={href}
            onChange={(e) => {
              setHref(e.target.value)
              if (error) setError(null)
            }}
            className="field"
          />
        )}
      </FormField>
      {needsText && (
        <FormField label="連結文字" required error={textError ?? undefined} description="沒有選取文字時，會插入這段文字作為連結。">
          {(control) => (
            <input
              {...control}
              type="text"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                if (textError) setTextError(null)
              }}
              className="field"
            />
          )}
        </FormField>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} className="btn btn-outline btn-sm">
          取消
        </button>
        {initialHref && (
          <button type="button" onClick={onRemove} className="btn btn-outline btn-sm">
            移除連結
          </button>
        )}
        <button type="submit" className="btn btn-primary btn-sm">
          套用連結
        </button>
      </div>
    </form>
  )
}
