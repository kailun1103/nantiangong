import { useMemo } from 'react'
import { getDemoDates, getDemoSlots } from '../../data/appointment'
import { formatDate } from '../../lib/date'
import Notice from '../ui/Notice'
import FieldError from './FieldError'

interface Props {
  date: string
  time: string
  specialDateOnly: boolean
  errors: { date?: string; time?: string }
  onDate: (iso: string) => void
  onTime: (time: string) => void
}

const chip =
  'flex flex-col items-center justify-center rounded-[2px] border border-line-strong bg-white transition-colors peer-checked:border-vermilion peer-checked:bg-vermilion peer-checked:text-paper peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-vermilion peer-disabled:border-line peer-disabled:bg-paper-2 peer-disabled:text-ink-muted peer-disabled:line-through'

export default function StepDateTime({ date, time, specialDateOnly, errors, onDate, onTime }: Props) {
  const dates = useMemo(() => getDemoDates(21), [])
  const slots = useMemo(() => (date ? getDemoSlots(date) : []), [date])

  return (
    <div className="space-y-10">
      <div>
        <h2 className="font-serif text-[1.625rem] tracking-[0.1em]">選擇日期與時段</h2>
        <p className="mt-2 text-ink-soft">以下日期與時段為示範資料，並非實際可預約時間。畫刪除線的選項代表額滿（示範）。</p>
        {specialDateOnly && (
          <Notice className="mt-5">此服務僅於特定日期辦理，實際辦理日期請洽本宮。</Notice>
        )}
      </div>

      <fieldset id="field-date" className="min-w-0" aria-describedby={errors.date ? 'err-date' : undefined}>
        <legend className="text-lg font-medium">預約日期</legend>
        <div className="no-scrollbar -mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-2 md:mx-0 md:grid md:grid-cols-7 md:overflow-visible md:px-0">
          {dates.map((d) => (
            <label key={d.iso} className={`relative shrink-0 ${d.available ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
              <input
                type="radio"
                name="date"
                value={d.iso}
                disabled={!d.available}
                checked={date === d.iso}
                onChange={() => onDate(d.iso)}
                className="peer sr-only"
              />
              <span className={`${chip} h-[5.25rem] w-16 md:w-auto`} aria-hidden="true">
                <span className="text-sm">{d.month}月</span>
                <span className="font-serif text-2xl leading-tight tabular-nums">{d.day}</span>
                <span className="text-sm">週{d.weekday}</span>
              </span>
              <span className="sr-only">
                {formatDate(d.iso)}
                {!d.available && '，額滿'}
              </span>
            </label>
          ))}
        </div>
        <FieldError id="err-date" message={errors.date} />
      </fieldset>

      <fieldset id="field-time" className="min-w-0" aria-describedby={errors.time ? 'err-time' : undefined}>
        <legend className="text-lg font-medium">預約時段</legend>
        {date ? (
          <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {slots.map((s) => (
              <label key={s.time} className={`relative ${s.available ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                <input
                  type="radio"
                  name="time"
                  value={s.time}
                  disabled={!s.available}
                  checked={time === s.time}
                  onChange={() => onTime(s.time)}
                  className="peer sr-only"
                />
                <span className={`${chip} h-12 font-medium tabular-nums`} aria-hidden="true">
                  {s.time}
                </span>
                <span className="sr-only">
                  {s.time}
                  {!s.available && '，額滿'}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-ink-muted">請先選擇日期，再選擇時段。</p>
        )}
        <FieldError id="err-time" message={errors.time} />
      </fieldset>
    </div>
  )
}
