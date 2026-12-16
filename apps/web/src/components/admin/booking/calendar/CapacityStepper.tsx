import { Minus, Plus } from 'lucide-react'

/*
 * CapacityStepper：名額輸入（− 數字 ＋）。數字框可直接輸入，按鈕一次加減 1，不超出 min～max。
 *
 * Props（CapacityStepperProps）
 * - value: 輸入框文字（送出前由呼叫端轉成整數並檢查）；onChange(value: string)
 * - min?: 預設 1（編輯時段時傳 max(1, 已預約人數)）；max?: 預設 99
 * - id?: 給 <label htmlFor> 用；invalid?、describedBy?: 錯誤狀態與說明
 * - label?: 按鈕名稱的前綴，預設「名額」→「名額減一」「名額加一」
 */

export interface CapacityStepperProps {
  value: string
  onChange: (value: string) => void
  min?: number
  max?: number
  id?: string
  invalid?: boolean
  describedBy?: string
  label?: string
}

export function CapacityStepper({ value, onChange, min = 1, max = 99, id, invalid, describedBy, label = '名額' }: CapacityStepperProps) {
  const current = Number(value)
  const numeric = value.trim() !== '' && Number.isFinite(current)

  function step(delta: number) {
    const base = numeric ? Math.round(current) : delta > 0 ? min - 1 : min
    onChange(String(Math.min(max, Math.max(min, base + delta))))
  }

  const button =
    'inline-flex w-11 items-center justify-center text-ink-soft hover:bg-paper-2 hover:text-ink disabled:cursor-not-allowed disabled:bg-transparent disabled:text-line-strong'

  return (
    <span className="inline-flex h-11 items-stretch rounded-[2px] border border-line-strong bg-white has-[input[aria-invalid=true]]:border-vermilion">
      <button type="button" onClick={() => step(-1)} disabled={numeric && current <= min} aria-label={`${label}減一`} className={button}>
        <Minus size={16} aria-hidden="true" />
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy || undefined}
        className="w-16 border-x border-line bg-white px-1 text-center tabular-nums [appearance:textfield] focus-visible:outline-offset-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button type="button" onClick={() => step(1)} disabled={numeric && current >= max} aria-label={`${label}加一`} className={button}>
        <Plus size={16} aria-hidden="true" />
      </button>
    </span>
  )
}
