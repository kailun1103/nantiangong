// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PanelFrame } from './PanelFrame'

/*
 * 編輯區外框：窄螢幕的下方編輯區高度（複製、快速排一天先半高）、把手的點按與上下滑、
 * 換面板時焦點移到新面板的標題（使用者操作過之後才移，載入頁面時不搶焦點）。
 */

afterEach(cleanup)

const aside = () => screen.getByRole('complementary', { name: '時段編輯區', hidden: true })
const handle = () => screen.getByRole('button', { name: /編輯區$/, hidden: true })

function Harness({ initialKey = 'day|2026-12-16', half = false }: { initialKey?: string; half?: boolean }) {
  const [key, setKey] = useState(initialKey)
  return (
    <>
      <button type="button" onClick={() => setKey('slot|s-1')}>
        換成時段
      </button>
      <PanelFrame open panelKey={key} half={half} desktop={false}>
        <h2>面板 {key}</h2>
      </PanelFrame>
    </>
  )
}

describe('PanelFrame 下方編輯區', () => {
  it('一般面板全高；點把手收合、再點展開', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect(aside().className).toContain('max-h-[78vh]')
    expect(handle().getAttribute('aria-expanded')).toBe('true')
    await user.click(screen.getByRole('button', { name: '收合編輯區' }))
    expect(aside().className).toContain('max-h-[3.25rem]')
    expect(handle().getAttribute('aria-expanded')).toBe('false')
    await user.click(screen.getByRole('button', { name: '展開編輯區' }))
    expect(aside().className).toContain('max-h-[78vh]')
  })

  it('複製、快速排一天先半高；點把手拉滿、再點縮回半高', async () => {
    const user = userEvent.setup()
    render(<Harness half />)
    expect(aside().className).toContain('max-h-[45vh]')
    await user.click(screen.getByRole('button', { name: '展開編輯區' }))
    expect(aside().className).toContain('max-h-[78vh]')
    await user.click(screen.getByRole('button', { name: '縮小編輯區' }))
    expect(aside().className).toContain('max-h-[45vh]')
  })

  it('把手往上滑拉滿、往下滑縮小（滑動後不再當成點一下）', () => {
    render(<Harness half />)
    fireEvent.pointerDown(handle(), { clientY: 400 })
    fireEvent.pointerUp(handle(), { clientY: 300 })
    fireEvent.click(handle())
    expect(aside().className).toContain('max-h-[78vh]')
    fireEvent.pointerDown(handle(), { clientY: 300 })
    fireEvent.pointerUp(handle(), { clientY: 420 })
    fireEvent.click(handle())
    expect(aside().className).toContain('max-h-[45vh]')
    fireEvent.pointerDown(handle(), { clientY: 300 })
    fireEvent.pointerUp(handle(), { clientY: 420 })
    expect(aside().className).toContain('max-h-[3.25rem]')
  })

  it('換面板：回到該面板的預設高度，焦點移到新面板的標題', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '收合編輯區' }))
    await user.click(screen.getByRole('button', { name: '換成時段' }))
    expect(aside().className).toContain('max-h-[78vh]')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: '面板 slot|s-1', hidden: true })))
  })

  it('窄螢幕收起編輯區：焦點回到打開它的日期，不掉到頁面最前面', async () => {
    const user = userEvent.setup()
    function Toggle() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            12 月 20 日
          </button>
          <PanelFrame open={open} panelKey={open ? 'day|2026-12-20' : 'none'} desktop={false}>
            {open && (
              <>
                <h2>12 月 20 日</h2>
                <button type="button" onClick={() => setOpen(false)}>
                  關閉
                </button>
              </>
            )}
          </PanelFrame>
        </>
      )
    }
    render(<Toggle />)
    const day = screen.getByRole('button', { name: '12 月 20 日' })
    await user.click(day)
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H2'))
    await user.click(screen.getByRole('button', { name: '關閉' }))
    await waitFor(() => expect(document.activeElement).toBe(day))
  })

  it('載入頁面時不搶焦點', () => {
    render(<Harness />)
    expect(document.activeElement).toBe(document.body)
  })
})
