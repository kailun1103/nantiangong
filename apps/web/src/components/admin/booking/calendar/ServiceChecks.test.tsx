// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ServiceChecks, type ServiceOption } from './ServiceChecks'

afterEach(cleanup)

const SERVICES: ServiceOption[] = [
  { id: 'a', name: '補運祭改' },
  { id: 'b', name: '命盤論事', bookingEnabled: false },
  { id: 's', name: '天赦日補財庫', specialDateOnly: true },
]

function Checks({ initial, error }: { initial: string[]; error?: string }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <ServiceChecks services={SERVICES} value={value} onChange={setValue} error={error} />
      <output data-testid="value">{value.join(',')}</output>
    </>
  )
}

const box = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^${name}`) }) as HTMLInputElement

describe('ServiceChecks', () => {
  it('一般服務直接列出；特殊日服務收在「特殊日服務」裡，沒選時收起', () => {
    render(<Checks initial={['a']} />)
    expect(screen.getByRole('group', { name: '服務' })).toBeTruthy()
    expect(box('補運祭改').checked).toBe(true)
    expect(screen.getByText('未開放')).toBeTruthy()
    const details = screen.getByText('特殊日服務').closest('details')
    expect(details?.open).toBe(false)
    expect(details?.contains(box('天赦日補財庫'))).toBe(true)
  })

  it('有勾特殊日服務時展開並顯示已選數量', () => {
    render(<Checks initial={['s']} />)
    const summary = screen.getByText('特殊日服務（已選 1）')
    expect(summary.closest('details')?.open).toBe(true)
  })

  it('勾選與取消會更新清單', async () => {
    const user = userEvent.setup()
    render(<Checks initial={['a']} />)
    await user.click(box('命盤論事'))
    expect(screen.getByTestId('value').textContent).toBe('a,b')
    await user.click(box('補運祭改'))
    expect(screen.getByTestId('value').textContent).toBe('b')
  })

  it('錯誤訊息連到每個勾選框', () => {
    render(<Checks initial={[]} error="請至少選擇一項服務" />)
    const message = screen.getByText('請至少選擇一項服務')
    expect(box('補運祭改').getAttribute('aria-invalid')).toBe('true')
    expect(box('補運祭改').getAttribute('aria-describedby')).toBe(message.id)
  })
})
