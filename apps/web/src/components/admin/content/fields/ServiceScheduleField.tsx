import { useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { taipeiToday } from '../../../../lib/date'
import ConfirmDialog from '../../ui/ConfirmDialog'
import FormField from '../../ui/FormField'
import { formatDateLines, parseDateLines, yearOfDates } from '../model/dateLines'
import { fieldError } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import type { ServiceScheduleGroupInput, ServiceScheduleInput } from '../model/payloads'
import TextField from './TextField'

const MAX = CONTENT_LIMITS.serviceSchedule

const ICON_BUTTON =
  'inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-ink disabled:opacity-40 max-sm:size-11'

const emptyGroup = (): ServiceScheduleGroupInput => ({ name: '', audience: '', summary: '', description: '', dates: [] })

function sameDates(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((date, index) => date === b[index])
}

interface DatesProps {
  dates: string[]
  year: number
  onChange: (dates: string[]) => void
  error?: string
  readOnly: boolean
}

/** 一個節日的日期：文字框每行一個日期，可整批貼上；看不懂的日期會列出來，不會存入 */
function DatesField({ dates, year, onChange, error, readOnly }: DatesProps) {
  const [text, setText] = useState(() => formatDateLines(dates, year))
  const parsed = parseDateLines(text, year)
  // 日期從別處改變（例如載入伺服器版本）時，文字框跟著更新；自己輸入時保留原文，不打斷輸入
  if (!sameDates(parsed.dates, [...dates].sort())) setText(formatDateLines(dates, year))

  const problem = parsed.problems.length ? `這些日期無法辨識，沒有存入：${parsed.problems.join('、')}` : undefined
  const tooMany = dates.length > MAX.dates ? `每個節日最多 ${MAX.dates} 個日期` : undefined
  return (
    <FormField
      label="日期"
      description={`每行一個，例如 2/25。可以整批貼上。目前 ${dates.length} 個日期。`}
      error={problem ?? tooMany ?? error}
    >
      {(control) => (
        <textarea
          {...control}
          rows={Math.min(12, Math.max(4, dates.length + 1))}
          value={text}
          readOnly={readOnly}
          onChange={(e) => {
            setText(e.target.value)
            onChange(parseDateLines(e.target.value, year).dates)
          }}
          className="field resize-y tabular-nums"
        />
      )}
    </FormField>
  )
}

interface Props {
  value: ServiceScheduleInput | null
  onChange: (value: ServiceScheduleInput | null) => void
  errors: Record<string, string>
  readOnly?: boolean
}

/**
 * 服務頁的節日說明、日期表與全年報名（例如麒麟日・鳳凰日）。
 * 多數服務用不到，預設只有一個「加入」按鈕。
 */
export default function ServiceScheduleField({ value, onChange, errors, readOnly = false }: Props) {
  const id = useId()
  const listRef = useRef<HTMLOListElement>(null)
  const [announcement, setAnnouncement] = useState('')
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const thisYear = Number(taipeiToday().slice(0, 4))
  const [year, setYear] = useState(() => yearOfDates(value?.groups.flatMap((group) => group.dates) ?? [], thisYear))

  if (!value) {
    if (readOnly) return <p className="text-ink-muted">這項服務沒有日期表。</p>
    return (
      <button
        type="button"
        onClick={() => onChange({ title: '', note: '', groups: [emptyGroup()], annualSignup: '' })}
        className="btn btn-outline btn-sm w-fit"
      >
        <Plus size={16} aria-hidden="true" />
        加入節日與日期表
      </button>
    )
  }

  const { groups } = value
  const set = (patch: Partial<ServiceScheduleInput>) => onChange({ ...value, ...patch })
  const setGroup = (index: number, patch: Partial<ServiceScheduleGroupInput>) =>
    set({ groups: groups.map((group, i) => (i === index ? { ...group, ...patch } : group)) })

  function focusGroup(index: number, selector: string) {
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-item-index="${index}"] ${selector}`)?.focus()
    })
  }

  function move(index: number, offset: -1 | 1) {
    const target = index + offset
    if (target < 0 || target >= groups.length) return
    const next = [...groups]
    ;[next[index], next[target]] = [next[target], next[index]]
    set({ groups: next })
    setAnnouncement(`已將第 ${index + 1} 個節日移到第 ${target + 1} 個`)
    focusGroup(target, offset < 0 ? '[data-move="up"]' : '[data-move="down"]')
  }

  function removeGroup(index: number) {
    set({ groups: groups.filter((_, i) => i !== index) })
    setAnnouncement(`已刪除第 ${index + 1} 個節日`)
    if (groups.length > 1) focusGroup(Math.min(index, groups.length - 2), 'input')
  }

  // 換年份：同年的日期改到新的一年，月日不變；跨到下一年的日期也跟著移動
  function changeYear(next: number) {
    const offset = next - year
    set({
      groups: groups.map((group) => ({
        ...group,
        dates: parseDateLines(
          group.dates.map((iso) => `${Number(iso.slice(0, 4)) + offset}${iso.slice(4)}`).join('\n'),
          next,
        ).dates,
      })),
    })
    setYear(next)
  }

  const years = [...new Set([year, thisYear - 1, thisYear, thisYear + 1, thisYear + 2, thisYear + 3])].sort((a, b) => a - b)
  const listError = errors['schedule.groups'] ?? errors.schedule

  return (
    <div className="flex flex-col gap-6">
      <ol ref={listRef} aria-label="節日" className="flex flex-col gap-4">
        {groups.map((group, index) => {
          const path = `schedule.groups.${index}`
          return (
            <li key={index} data-item-index={index} className="flex flex-col gap-5 border border-line px-4 py-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-medium">節日 {index + 1}</p>
                {!readOnly && (
                  <div className="flex shrink-0 gap-1">
                    <button type="button" data-move="up" onClick={() => move(index, -1)} disabled={index === 0} className={ICON_BUTTON}>
                      <ArrowUp size={16} aria-hidden="true" />
                      <span className="sr-only">上移第 {index + 1} 個節日</span>
                    </button>
                    <button
                      type="button"
                      data-move="down"
                      onClick={() => move(index, 1)}
                      disabled={index === groups.length - 1}
                      className={ICON_BUTTON}
                    >
                      <ArrowDown size={16} aria-hidden="true" />
                      <span className="sr-only">下移第 {index + 1} 個節日</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeGroup(index)}
                      className={`${ICON_BUTTON} hover:border-vermilion hover:text-vermilion`}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      <span className="sr-only">刪除第 {index + 1} 個節日</span>
                    </button>
                  </div>
                )}
              </div>
              <div className="grid gap-5 md:grid-cols-3">
                <TextField
                  label="節日名稱"
                  required
                  value={group.name}
                  onChange={(name) => setGroup(index, { name })}
                  max={MAX.groupName}
                  placeholder="例如 麒麟日"
                  error={fieldError(errors, `${path}.name`)}
                  readOnly={readOnly}
                />
                <TextField
                  label="對象"
                  value={group.audience}
                  onChange={(audience) => setGroup(index, { audience })}
                  max={MAX.audience}
                  placeholder="例如 主旺男"
                  error={fieldError(errors, `${path}.audience`)}
                  readOnly={readOnly}
                />
                <TextField
                  label="祈求項目"
                  value={group.summary}
                  onChange={(summary) => setGroup(index, { summary })}
                  max={MAX.summary}
                  placeholder="例如 補文昌工作運"
                  error={fieldError(errors, `${path}.summary`)}
                  readOnly={readOnly}
                />
              </div>
              <TextField
                label="說明"
                rows={2}
                value={group.description}
                onChange={(description) => setGroup(index, { description })}
                max={MAX.description}
                error={fieldError(errors, `${path}.description`)}
                readOnly={readOnly}
              />
              <DatesField
                dates={group.dates}
                year={year}
                onChange={(dates) => setGroup(index, { dates })}
                error={fieldError(errors, `${path}.dates`)}
                readOnly={readOnly}
              />
            </li>
          )
        })}
      </ol>
      {listError && <p className="text-[0.9375rem] text-vermilion">{listError}</p>}
      {!readOnly && (
        <button
          type="button"
          onClick={() => {
            set({ groups: [...groups, emptyGroup()] })
            focusGroup(groups.length, 'input')
          }}
          disabled={groups.length >= MAX.groups}
          className="btn btn-outline btn-sm w-fit"
        >
          <Plus size={16} aria-hidden="true" />
          新增節日
        </button>
      )}

      <div className="grid gap-6 md:grid-cols-[10rem_minmax(0,1fr)]">
        <div>
          <label htmlFor={`${id}-year`} className="font-medium">
            日期的年份
          </label>
          <select
            id={`${id}-year`}
            value={year}
            disabled={readOnly}
            onChange={(e) => changeYear(Number(e.target.value))}
            className="field mt-2"
          >
            {years.map((option) => (
              <option key={option} value={option}>
                {option} 年
              </option>
            ))}
          </select>
        </div>
        <TextField
          label="日期表標題"
          value={value.title}
          onChange={(title) => set({ title })}
          max={MAX.title}
          placeholder="例如 丁未年 十個吉日"
          error={fieldError(errors, 'schedule.title')}
          readOnly={readOnly}
        />
      </div>
      <TextField
        label="日期表說明"
        rows={2}
        value={value.note}
        onChange={(note) => set({ note })}
        max={MAX.note}
        error={fieldError(errors, 'schedule.note')}
        readOnly={readOnly}
      />
      <TextField
        label="全年報名說明"
        rows={4}
        value={value.annualSignup}
        onChange={(annualSignup) => set({ annualSignup })}
        max={MAX.annualSignup}
        description="有填才會顯示，下方附「LINE 報名全年」按鈕。"
        error={fieldError(errors, 'schedule.annualSignup')}
        readOnly={readOnly}
      />

      {!readOnly && (
        <button type="button" onClick={() => setConfirmingRemove(true)} className="btn btn-outline btn-sm w-fit">
          <Trash2 size={16} aria-hidden="true" />
          移除整個日期表
        </button>
      )}
      <ConfirmDialog
        open={confirmingRemove}
        title="移除節日與日期表？"
        description="這裡填的節日、日期與全年報名說明都會清掉。"
        confirmLabel="移除"
        tone="danger"
        onConfirm={() => {
          setConfirmingRemove(false)
          onChange(null)
        }}
        onCancel={() => setConfirmingRemove(false)}
      />
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}
