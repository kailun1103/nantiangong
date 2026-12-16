// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TimeSelect } from './TimeSelect'

afterEach(cleanup)

const options = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => o.textContent)

describe('TimeSelect', () => {
  it('24 小時制、每 5 分鐘一格；沒有值時先顯示「請選擇」', () => {
    render(<TimeSelect ariaLabel="開始" value="" onChange={() => {}} />)
    const list = options(screen.getByRole('combobox', { name: '開始' }))
    expect(list[0]).toBe('請選擇')
    expect(list[1]).toBe('00:00')
    expect(list[2]).toBe('00:05')
    expect(list.at(-1)).toBe('23:55')
    expect(list).toHaveLength(1 + 288)
  })

  it('結束時間只列開始之後的時間並標出長度；不在格上的值仍保留', () => {
    render(<TimeSelect ariaLabel="結束" value="10:07" after="09:00" onChange={() => {}} />)
    const select = screen.getByRole('combobox', { name: '結束' }) as HTMLSelectElement
    const list = options(select)
    expect(list[0]).toBe('10:07')
    expect(list[1]).toBe('09:05（5 分）')
    expect(list).toContain('10:30（1時30分）')
    expect(list).toContain('11:00（2 小時）')
    expect(select.value).toBe('10:07')
  })

  it('選了就回傳 HH:mm；錯誤狀態與說明連到欄位', async () => {
    const onChange = vi.fn()
    function Field() {
      const [value, setValue] = useState('09:00')
      return (
        <TimeSelect
          ariaLabel="開始"
          value={value}
          invalid
          describedBy="err"
          onChange={(v) => {
            setValue(v)
            onChange(v)
          }}
        />
      )
    }
    render(<Field />)
    const select = screen.getByRole('combobox', { name: '開始' }) as HTMLSelectElement
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(select.getAttribute('aria-describedby')).toBe('err')
    await userEvent.setup().selectOptions(select, '13:25')
    expect(onChange).toHaveBeenCalledWith('13:25')
    expect(select.value).toBe('13:25')
  })
})
