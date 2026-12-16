import { clockOptions } from './time'

/*
 * TimeSelect：24 小時制、每 5 分鐘一格的時間下拉選單（原生 <select>，選項來自 clockOptions()）。
 *
 * Props（TimeSelectProps）
 * - value: '' 或 HH:mm；onChange(value) 選了就呼叫
 * - after?: 結束時間欄位傳開始時間 → 只列之後的時間，選項文字加上長度「10:30（1時30分）」
 * - id?, name?, disabled?, invalid?（aria-invalid）, describedBy?（aria-describedby）
 * - ariaLabel?: 沒有可見 <label htmlFor> 時的名稱（例如「休息開始」）
 * - className?: 取代預設外觀（預設 FIELD_CLASS）
 *
 * 開始時間改變時，結束時間由呼叫端用 time.ts 的 shiftEnd(prev, nextStart) 跟著移動，保持原本長度：
 *   onChange={(start) => setRange((r) => ({ startTime: start, endTime: shiftEnd(r, start) || (r.endTime > start ? r.endTime : '') }))}
 *
 * FIELD_CLASS：面板裡輸入框（日期、文字、下拉）共用的緊湊外觀，其他面板可直接套用。
 */

export const FIELD_CLASS =
  'h-11 w-full min-w-0 rounded-[2px] border border-line-strong bg-white px-2 tabular-nums text-ink hover:border-ink-muted focus-visible:border-vermilion aria-[invalid=true]:border-vermilion disabled:cursor-not-allowed disabled:bg-paper-2 disabled:text-ink-muted'

export interface TimeSelectProps {
  value: string
  onChange: (value: string) => void
  /** 結束時間欄位：只列晚於這個時間的選項，並標出長度 */
  after?: string
  id?: string
  name?: string
  disabled?: boolean
  invalid?: boolean
  describedBy?: string
  ariaLabel?: string
  className?: string
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

export function TimeSelect({ value, onChange, after, id, name, disabled, invalid, describedBy, ariaLabel, className }: TimeSelectProps) {
  const options = clockOptions(after && CLOCK.test(after) ? after : undefined)
  // 目前的值不在格上（例如舊資料 09:07）或早於開始時間：仍列出，避免下拉顯示成別的時間
  const missing = value !== '' && !options.some((o) => o.value === value)
  return (
    <select
      id={id}
      name={name}
      value={value}
      disabled={disabled}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy || undefined}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      className={className ?? FIELD_CLASS}
    >
      {value === '' && <option value="">請選擇</option>}
      {missing && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}
