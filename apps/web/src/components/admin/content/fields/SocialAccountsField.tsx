import { useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { facebookName } from '../../../../lib/facebook'
import { instagramHandle } from '../../../../lib/instagram'
import type { SocialAccountInput } from '../model/payloads'
import { charCount, isHttpsUrl } from '../model/validation'

export type SocialPlatform = 'instagram' | 'facebook'

const PLATFORMS = {
  instagram: {
    name: 'Instagram',
    field: 'instagramAccounts',
    urlHint: '貼上帳號首頁的網址（https:// 開頭）。',
    placeholder: 'https://www.instagram.com/帳號名稱/',
    displayName: instagramHandle,
  },
  facebook: {
    name: 'Facebook',
    field: 'facebookAccounts',
    urlHint: '貼上粉絲專頁首頁的網址（https:// 開頭）。',
    placeholder: 'https://www.facebook.com/粉絲專頁名稱/',
    displayName: facebookName,
  },
} as const

interface Props {
  platform: SocialPlatform
  accounts: SocialAccountInput[]
  onChange: (accounts: SocialAccountInput[]) => void
  maxAccounts: number
  maxLabelLength: number
  maxUrlLength: number
  /** 伺服器回傳的欄位錯誤（路徑已去掉 payload. 前綴） */
  errors: Record<string, string>
  readOnly?: boolean
}

const ICON_BUTTON =
  'inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-ink disabled:opacity-40 max-sm:size-11'

/**
 * 社群帳號清單（Instagram、Facebook）：每個帳號有網址與選填的說明（例如「南天宮」「禾光道室」）。
 * 可新增、刪除與排序；官網依這裡的順序顯示。網址留空的帳號不會出現在官網，發布時會被擋下提醒。
 */
export default function SocialAccountsField({
  platform,
  accounts,
  onChange,
  maxAccounts,
  maxLabelLength,
  maxUrlLength,
  errors,
  readOnly = false,
}: Props) {
  const { name, field, urlHint, placeholder, displayName } = PLATFORMS[platform]
  const id = useId()
  const listRef = useRef<HTMLOListElement>(null)
  const [announcement, setAnnouncement] = useState('')
  const listError = errors[field]

  function focusItem(index: number, selector: string) {
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-item-index="${index}"] ${selector}`)?.focus()
    })
  }

  function update(index: number, patch: Partial<SocialAccountInput>) {
    onChange(accounts.map((account, i) => (i === index ? { ...account, ...patch } : account)))
  }

  function move(index: number, offset: -1 | 1) {
    const target = index + offset
    if (target < 0 || target >= accounts.length) return
    const next = [...accounts]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
    setAnnouncement(`已將第 ${index + 1} 個帳號移到第 ${target + 1} 個`)
    focusItem(target, offset < 0 ? '[data-move="up"]' : '[data-move="down"]')
  }

  function remove(index: number) {
    onChange(accounts.filter((_, i) => i !== index))
    setAnnouncement(`已刪除第 ${index + 1} 個帳號`)
    if (accounts.length > 1) focusItem(Math.min(index, accounts.length - 2), '[data-field="url"]')
  }

  function add() {
    onChange([...accounts, { label: '', url: '' }])
    focusItem(accounts.length, '[data-field="url"]')
  }

  return (
    <fieldset
      aria-describedby={`${id}-description${listError ? ` ${id}-error` : ''}`}
      aria-invalid={listError ? true : undefined}
      tabIndex={listError ? -1 : undefined}
      className="min-w-0"
    >
      <legend className="flex items-baseline gap-2 font-medium">
        {`${name} 帳號`}
        <span className="text-sm font-normal text-ink-muted">選填，最多 {maxAccounts} 個</span>
      </legend>
      <p id={`${id}-description`} className="mt-1 text-[0.9375rem] text-ink-muted">
        {urlHint}
        說明會顯示在帳號旁，例如「南天宮」「禾光道室」，可留空。官網的頁尾、首頁與聯絡頁依這裡的順序顯示。
      </p>
      {accounts.length > 0 && (
        <ol ref={listRef} className="mt-3 flex flex-col gap-4">
          {accounts.map((account, index) => {
            const urlId = `${id}-${index}-url`
            const labelId = `${id}-${index}-label`
            const urlError =
              errors[`${field}.${index}.url`] ??
              (account.url && !isHttpsUrl(account.url) ? '請輸入 https:// 開頭的完整網址' : undefined)
            const labelError = errors[`${field}.${index}.label`]
            const labelLength = charCount(account.label)
            const showHandle = account.url !== '' && urlError === undefined
            return (
              <li key={index} data-item-index={index} className="flex flex-col gap-2 border border-line px-4 py-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-medium">帳號 {index + 1}</p>
                  {!readOnly && (
                    <div className="flex shrink-0 gap-1">
                      <button type="button" data-move="up" onClick={() => move(index, -1)} disabled={index === 0} className={ICON_BUTTON}>
                        <ArrowUp size={16} aria-hidden="true" />
                        <span className="sr-only">上移第 {index + 1} 個帳號</span>
                      </button>
                      <button
                        type="button"
                        data-move="down"
                        onClick={() => move(index, 1)}
                        disabled={index === accounts.length - 1}
                        className={ICON_BUTTON}
                      >
                        <ArrowDown size={16} aria-hidden="true" />
                        <span className="sr-only">下移第 {index + 1} 個帳號</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(index)}
                        className={`${ICON_BUTTON} hover:border-vermilion hover:text-vermilion`}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                        <span className="sr-only">刪除第 {index + 1} 個帳號</span>
                      </button>
                    </div>
                  )}
                </div>
                <div className="grid gap-4 md:grid-cols-[minmax(0,0.6fr)_minmax(0,1.4fr)]">
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={labelId} className="text-[0.9375rem]">
                      說明 <span className="text-sm text-ink-muted">選填</span>
                    </label>
                    <input
                      id={labelId}
                      type="text"
                      value={account.label}
                      readOnly={readOnly}
                      placeholder="例如 南天宮"
                      onChange={(e) => update(index, { label: e.target.value })}
                      aria-invalid={labelError || labelLength > maxLabelLength ? true : undefined}
                      aria-describedby={`${labelId}-count${labelError ? ` ${labelId}-error` : ''}`}
                      className="field"
                    />
                    <div className="flex justify-between gap-4">
                      {labelError ? (
                        <p id={`${labelId}-error`} className="text-[0.9375rem] text-vermilion">
                          {labelError}
                        </p>
                      ) : (
                        <span />
                      )}
                      <p
                        id={`${labelId}-count`}
                        className={`text-sm tabular-nums ${labelLength > maxLabelLength ? 'text-vermilion' : 'text-ink-muted'}`}
                      >
                        {labelLength}／{maxLabelLength}
                      </p>
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={urlId} className="text-[0.9375rem]">
                      網址 <span className="text-sm text-vermilion">必填</span>
                    </label>
                    <input
                      id={urlId}
                      data-field="url"
                      type="url"
                      inputMode="url"
                      value={account.url}
                      readOnly={readOnly}
                      maxLength={maxUrlLength}
                      placeholder={placeholder}
                      onChange={(e) => update(index, { url: e.target.value.trim() })}
                      aria-required
                      aria-invalid={urlError ? true : undefined}
                      aria-describedby={urlError ? `${urlId}-error` : showHandle ? `${urlId}-handle` : undefined}
                      className="field"
                    />
                    {urlError ? (
                      <p id={`${urlId}-error`} className="text-[0.9375rem] text-vermilion">
                        {urlError}
                      </p>
                    ) : (
                      showHandle && (
                        <p id={`${urlId}-handle`} className="text-[0.9375rem] text-ink-muted">
                          官網顯示為：{displayName(account.url)}
                        </p>
                      )
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {!readOnly && (
        <button type="button" onClick={add} disabled={accounts.length >= maxAccounts} className="btn btn-outline btn-sm mt-3">
          <Plus size={16} aria-hidden="true" />
          {`新增 ${name} 帳號`}
        </button>
      )}
      {listError && (
        <p id={`${id}-error`} className="mt-1.5 text-[0.9375rem] text-vermilion">
          {listError}
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </fieldset>
  )
}
