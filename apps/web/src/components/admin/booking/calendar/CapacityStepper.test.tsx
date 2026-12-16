// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CapacityStepper } from './CapacityStepper'

afterEach(cleanup)

function Stepper({ initial, min, max }: { initial: string; min?: number; max?: number }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <label htmlFor="cap">名額</label>
      <CapacityStepper id="cap" value={value} onChange={setValue} min={min} max={max} />
    </>
  )
}

const input = () => screen.getByLabelText('名額') as HTMLInputElement
const minus = () => screen.getByRole('button', { name: '名額減一' }) as HTMLButtonElement
const plus = () => screen.getByRole('button', { name: '名額加一' }) as HTMLButtonElement

describe('CapacityStepper', () => {
  it('按鈕一次加減 1，到下限、上限時停用', async () => {
    const user = userEvent.setup()
    render(<Stepper initial="3" min={2} max={4} />)
    await user.click(minus())
    expect(input().value).toBe('2')
    expect(minus().disabled).toBe(true)
    await user.click(plus())
    await user.click(plus())
    expect(input().value).toBe('4')
    expect(plus().disabled).toBe(true)
  })

  it('可直接輸入；空白或超出範圍時按鈕把值拉回範圍內', async () => {
    const user = userEvent.setup()
    render(<Stepper initial="5" />)
    await user.clear(input())
    expect(input().value).toBe('')
    await user.click(plus())
    expect(input().value).toBe('1')
    await user.clear(input())
    await user.type(input(), '150')
    await user.click(minus())
    expect(input().value).toBe('99')
  })
})
