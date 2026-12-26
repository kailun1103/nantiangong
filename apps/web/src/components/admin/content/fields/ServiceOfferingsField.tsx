import { useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import ConfirmDialog from '../../ui/ConfirmDialog'
import { fieldError } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import { USAGE_PREVIEWS } from '../model/media'
import type { ServiceOfferingInput, ServiceOfferingsInput } from '../model/payloads'
import ContentMediaPicker from './ContentMediaPicker'
import TextField from './TextField'

const MAX = CONTENT_LIMITS.serviceOfferings

const ICON_BUTTON =
  'inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-ink disabled:opacity-40 max-sm:size-11'

const emptyItem = (): ServiceOfferingInput => ({ name: '', description: '', when: '', fee: '', image: null })

const isEmpty = (item: ServiceOfferingInput) => item.image === null && [item.name, item.description, item.when, item.fee].every((text) => !text.trim())

interface Props {
  value: ServiceOfferingsInput | null
  onChange: (value: ServiceOfferingsInput | null) => void
  errors: Record<string, string>
  readOnly?: boolean
}

/**
 * 服務頁一格一項的辦理項目（例如天赦日的其他補財庫法事、專項吉事的四大格）。
 * 多數服務用不到，預設只有一個「加入」按鈕；沒填名稱的格子官網不顯示，可以先排好再慢慢填。
 */
export default function ServiceOfferingsField({ value, onChange, errors, readOnly = false }: Props) {
  const id = useId()
  const listRef = useRef<HTMLOListElement>(null)
  const [announcement, setAnnouncement] = useState('')
  // 等待確認刪除的格子；'all' 是移除全部
  const [confirming, setConfirming] = useState<number | 'all' | null>(null)

  if (!value) {
    if (readOnly) return <p className="text-ink-muted">這項服務沒有項目格子。</p>
    return (
      <button
        type="button"
        onClick={() => onChange({ title: '', placement: 'TOP', items: [emptyItem()] })}
        className="btn btn-outline btn-sm w-fit"
      >
        <Plus size={16} aria-hidden="true" />
        加入項目格子
      </button>
    )
  }

  const { items } = value
  const set = (patch: Partial<ServiceOfferingsInput>) => onChange({ ...value, ...patch })
  const setItem = (index: number, patch: Partial<ServiceOfferingInput>) =>
    set({ items: items.map((item, i) => (i === index ? { ...item, ...patch } : item)) })

  function focusItem(index: number, selector: string) {
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-item-index="${index}"] ${selector}`)?.focus()
    })
  }

  function move(index: number, offset: -1 | 1) {
    const target = index + offset
    if (target < 0 || target >= items.length) return
    const next = [...items]
    ;[next[index], next[target]] = [next[target], next[index]]
    set({ items: next })
    setAnnouncement(`已將第 ${index + 1} 格移到第 ${target + 1} 格`)
    focusItem(target, offset < 0 ? '[data-move="up"]' : '[data-move="down"]')
  }

  function removeItem(index: number) {
    set({ items: items.filter((_, i) => i !== index) })
    setAnnouncement(`已刪除第 ${index + 1} 格`)
    if (items.length > 1) focusItem(Math.min(index, items.length - 2), 'input')
  }

  const listError = errors['offerings.items'] ?? errors.offerings

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 md:grid-cols-2">
        <TextField
          label="區塊標題"
          value={value.title}
          onChange={(title) => set({ title })}
          max={MAX.title}
          placeholder="例如 其他補財庫法事"
          description="沒填時官網顯示「辦理項目」。"
          error={fieldError(errors, 'offerings.title')}
          readOnly={readOnly}
        />
        <div>
          <label htmlFor={`${id}-placement`} className="font-medium">
            顯示位置
          </label>
          <select
            id={`${id}-placement`}
            value={value.placement}
            disabled={readOnly}
            onChange={(e) => set({ placement: e.target.value === 'BOTTOM' ? 'BOTTOM' : 'TOP' })}
            className="field mt-2"
          >
            <option value="TOP">頁面上方，適用情況與費用之前</option>
            <option value="BOTTOM">頁面下方，適用情況與費用之後</option>
          </select>
        </div>
      </div>

      <ol ref={listRef} aria-label="項目格子" className="flex flex-col gap-4">
        {items.map((item, index) => {
          const path = `offerings.items.${index}`
          return (
            <li key={index} data-item-index={index} className="flex flex-col gap-5 border border-line px-4 py-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-medium">
                  第 {index + 1} 格
                  {!item.name.trim() && <span className="ml-2 text-[0.9375rem] font-normal text-ink-muted">沒有名稱，官網不顯示</span>}
                </p>
                {!readOnly && (
                  <div className="flex shrink-0 gap-1">
                    <button type="button" data-move="up" onClick={() => move(index, -1)} disabled={index === 0} className={ICON_BUTTON}>
                      <ArrowUp size={16} aria-hidden="true" />
                      <span className="sr-only">上移第 {index + 1} 格</span>
                    </button>
                    <button
                      type="button"
                      data-move="down"
                      onClick={() => move(index, 1)}
                      disabled={index === items.length - 1}
                      className={ICON_BUTTON}
                    >
                      <ArrowDown size={16} aria-hidden="true" />
                      <span className="sr-only">下移第 {index + 1} 格</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => (isEmpty(item) ? removeItem(index) : setConfirming(index))}
                      className={`${ICON_BUTTON} hover:border-vermilion hover:text-vermilion`}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      <span className="sr-only">刪除第 {index + 1} 格</span>
                    </button>
                  </div>
                )}
              </div>
              <TextField
                label="名稱"
                value={item.name}
                onChange={(name) => setItem(index, { name })}
                max={MAX.name}
                placeholder="例如 造庫法事"
                error={fieldError(errors, `${path}.name`)}
                readOnly={readOnly}
              />
              <TextField
                label="說明"
                rows={3}
                value={item.description}
                onChange={(description) => setItem(index, { description })}
                max={MAX.description}
                error={fieldError(errors, `${path}.description`)}
                readOnly={readOnly}
              />
              <div className="grid gap-5 md:grid-cols-2">
                <TextField
                  label="辦理日期"
                  value={item.when}
                  onChange={(when) => setItem(index, { when })}
                  max={MAX.when}
                  placeholder="例如 每月初一、十五"
                  error={fieldError(errors, `${path}.when`)}
                  readOnly={readOnly}
                />
                <TextField
                  label="費用"
                  value={item.fee}
                  onChange={(fee) => setItem(index, { fee })}
                  max={MAX.fee}
                  error={fieldError(errors, `${path}.fee`)}
                  readOnly={readOnly}
                />
              </div>
              <ContentMediaPicker
                label="照片"
                value={item.image}
                onChange={(image) => setItem(index, { image })}
                error={fieldError(errors, `${path}.image`)}
                aspect="cover"
                previews={USAGE_PREVIEWS.serviceOffering}
                readOnly={readOnly}
              />
            </li>
          )
        })}
      </ol>
      {listError && <p className="text-[0.9375rem] text-vermilion">{listError}</p>}
      {!readOnly && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => {
              set({ items: [...items, emptyItem()] })
              focusItem(items.length, 'input')
            }}
            disabled={items.length >= MAX.items}
            className="btn btn-outline btn-sm"
          >
            <Plus size={16} aria-hidden="true" />
            新增一格
          </button>
          <button type="button" onClick={() => setConfirming('all')} className="btn btn-outline btn-sm">
            <Trash2 size={16} aria-hidden="true" />
            移除全部格子
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirming !== null}
        title={confirming === 'all' ? '移除全部格子？' : `刪除第 ${(confirming ?? 0) + 1} 格？`}
        description={confirming === 'all' ? '區塊標題和每一格填的內容都會清掉。' : '這一格填的內容會清掉，照片仍留在媒體庫。'}
        confirmLabel={confirming === 'all' ? '移除' : '刪除'}
        tone="danger"
        onConfirm={() => {
          if (confirming === 'all') onChange(null)
          else if (confirming !== null) removeItem(confirming)
          setConfirming(null)
        }}
        onCancel={() => setConfirming(null)}
      />
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}
