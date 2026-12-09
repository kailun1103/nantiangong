import { useMemo } from 'react'
import { diffLines, diffPayloads, type FieldDiff, type FieldLabels } from '../model/diff'

interface Props {
  before: unknown
  after: unknown
  labels: FieldLabels
  /** 兩邊的名稱，例如「公開版本」「目前草稿」 */
  beforeLabel: string
  afterLabel: string
  /** 沒有差異時的說明 */
  emptyText?: string
}

function LineDiff({ diff }: { diff: FieldDiff }) {
  const lines = diffLines(diff.before, diff.after)
  return (
    <pre className="overflow-x-auto border border-line bg-white p-0 font-sans text-[0.9375rem] leading-7 whitespace-pre-wrap">
      {lines.map((line, index) => (
        <div
          key={index}
          className={`px-3 ${line.type === 'added' ? 'bg-[#eef4ee] text-[#2f5638]' : line.type === 'removed' ? 'bg-[#fbf0ee] text-vermilion-deep line-through decoration-1' : 'text-ink-soft'}`}
        >
          <span aria-hidden="true" className="mr-2 inline-block w-3 select-none">
            {line.type === 'added' ? '+' : line.type === 'removed' ? '−' : ' '}
          </span>
          <span className="sr-only">{line.type === 'added' ? '新增：' : line.type === 'removed' ? '刪除：' : ''}</span>
          {line.text || ' '}
        </div>
      ))}
    </pre>
  )
}

/** 兩份 payload 的逐欄差異；多行文字以逐行標示新增（+）與刪除（−） */
export default function PayloadDiff({ before, after, labels, beforeLabel, afterLabel, emptyText = '兩個版本內容相同。' }: Props) {
  const diffs = useMemo(() => diffPayloads(before, after, labels), [before, after, labels])

  if (!diffs.length) return <p className="text-ink-soft">{emptyText}</p>

  return (
    <div>
      <p className="mb-3 text-[0.9375rem] text-ink-muted">
        共 {diffs.length} 個欄位不同。左／上為「{beforeLabel}」，右／下為「{afterLabel}」；長文以 + 表示新增、− 表示刪除。
      </p>
      <ul className="flex flex-col gap-4">
        {diffs.map((diff) => {
          const multiline = diff.before.includes('\n') || diff.after.includes('\n') || diff.before.length + diff.after.length > 160
          return (
            <li key={diff.path} className="border-l-2 border-gold pl-4">
              <p className="font-medium">{diff.label}</p>
              {multiline ? (
                <div className="mt-2">
                  <LineDiff diff={diff} />
                </div>
              ) : (
                <dl className="mt-2 grid gap-2 md:grid-cols-2">
                  <div className="border border-line bg-[#fbf0ee]/60 px-3 py-2">
                    <dt className="text-sm text-ink-muted">{beforeLabel}</dt>
                    <dd className="break-words">{diff.before}</dd>
                  </div>
                  <div className="border border-line bg-[#eef4ee]/60 px-3 py-2">
                    <dt className="text-sm text-ink-muted">{afterLabel}</dt>
                    <dd className="break-words">{diff.after}</dd>
                  </div>
                </dl>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
