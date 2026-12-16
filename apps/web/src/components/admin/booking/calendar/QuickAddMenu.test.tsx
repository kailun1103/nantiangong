// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QuickAddMenu } from './QuickAddMenu'
import type { QuickAddRequest } from './types'

/*
 * 快速新增選單：位置（貼著游標、靠邊時往回翻）、項目、鍵盤操作與各種關閉方式。
 */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function renderMenu(request: Partial<QuickAddRequest> = {}) {
  const onChoose = vi.fn()
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(<QuickAddMenu request={{ date: '2026-12-23', startTime: '09:30', x: 100, y: 120, ...request }} onChoose={onChoose} onClose={onClose} />)
  return { user, onChoose, onClose }
}

const menu = () => screen.getByRole('menu')
const items = () => within(menu()).getAllByRole('menuitem')
const focused = () => document.activeElement?.textContent

describe('QuickAddMenu 快速新增選單', () => {
  it('標題是日期與時間；項目與這一天面板的「新增 ▾」相同；開啟時聚焦第一項', () => {
    renderMenu()
    expect(screen.getByRole('menu', { name: '在 12 月 23 日（三） 09:30 新增' })).toBeTruthy()
    expect(screen.getByText('在 12 月 23 日（三） 09:30 新增').getAttribute('aria-hidden')).toBe('true')
    expect(items().map((item) => item.textContent)).toEqual(['一個時段', '快速排一天', '內部行程'])
    expect(focused()).toBe('一個時段')
  })

  it('月檢視沒有時間：標題只有日期', () => {
    renderMenu({ startTime: undefined })
    expect(screen.getByRole('menu', { name: '在 12 月 23 日（三） 新增' })).toBeTruthy()
  })

  it('貼著游標出現；靠近右邊或下面時往左、往上開，且不超出視窗', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 150 } as DOMRect)
    const viewWidth = document.documentElement.clientWidth || window.innerWidth
    const viewHeight = document.documentElement.clientHeight || window.innerHeight
    const box = () => menu().parentElement!

    renderMenu({ x: 100, y: 120 })
    expect([box().style.left, box().style.top]).toEqual(['100px', '120px'])
    cleanup()

    renderMenu({ x: viewWidth - 20, y: viewHeight - 10 })
    expect([box().style.left, box().style.top]).toEqual([`${viewWidth - 220}px`, `${viewHeight - 160}px`])
    cleanup()

    // 往回翻也放不下（例如很窄的畫面）：貼齊邊緣留 8px
    renderMenu({ x: 2, y: 3 })
    expect([box().style.left, box().style.top]).toEqual(['8px', '8px'])
  })

  it('↑↓ 循環移動，Home／End 到第一項／最後一項', async () => {
    const { user } = renderMenu()
    await user.keyboard('{ArrowDown}')
    expect(focused()).toBe('快速排一天')
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(focused()).toBe('一個時段')
    await user.keyboard('{ArrowUp}')
    expect(focused()).toBe('內部行程')
    await user.keyboard('{Home}')
    expect(focused()).toBe('一個時段')
    await user.keyboard('{End}')
    expect(focused()).toBe('內部行程')
  })

  it('Enter、空白鍵或點一下選擇該項', async () => {
    const { user, onChoose, onClose } = renderMenu()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onChoose).toHaveBeenLastCalledWith('batch')
    await user.keyboard('{End} ')
    expect(onChoose).toHaveBeenLastCalledWith('schedule')
    await user.click(screen.getByRole('menuitem', { name: '一個時段' }))
    expect(onChoose).toHaveBeenLastCalledWith('slot')
    expect(onChoose).toHaveBeenCalledTimes(3)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Esc 只關選單：不傳到工作區（工作區的 Esc 會關閉面板）', async () => {
    const onDocumentKey = vi.fn()
    document.addEventListener('keydown', onDocumentKey)
    try {
      const { user, onClose } = renderMenu()
      await user.keyboard('{Escape}')
      expect(onClose).toHaveBeenCalledWith(true)
      expect(onDocumentKey).not.toHaveBeenCalled()
    } finally {
      document.removeEventListener('keydown', onDocumentKey)
    }
  })

  it('Tab 關閉選單，焦點交給工作區放回日曆', async () => {
    const { user, onClose } = renderMenu()
    await user.keyboard('{Tab}')
    expect(onClose).toHaveBeenCalledWith(true)
  })

  it('點選單以外的地方關閉（焦點跟著點的地方走）；點選單裡面不關', () => {
    const { onClose } = renderMenu()
    fireEvent.pointerDown(screen.getByText('在 12 月 23 日（三） 09:30 新增'))
    fireEvent.pointerDown(items()[1]!)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.pointerDown(document.body)
    expect(onClose).toHaveBeenCalledWith(false)
  })

  it('捲動或改變視窗大小時關閉', () => {
    const { onClose } = renderMenu()
    fireEvent.scroll(window)
    expect(onClose).toHaveBeenLastCalledWith(true)
    cleanup()

    const second = renderMenu()
    // 焦點已經不在選單裡：不必搬移焦點
    items()[0]!.blur()
    window.dispatchEvent(new Event('resize'))
    expect(second.onClose).toHaveBeenLastCalledWith(false)
  })
})
