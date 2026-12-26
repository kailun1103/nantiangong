// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen } from '@testing-library/react'
import { renderWithProviders } from '../../test-support/render'
import BackToTop from './BackToTop'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setScrollY(0)
})

function setScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', { configurable: true, value })
}

function scrollPage(value: number) {
  act(() => {
    setScrollY(value)
    window.dispatchEvent(new Event('scroll'))
  })
}

function renderPage(path = '/') {
  return renderWithProviders(
    <>
      <main id="main" tabIndex={-1} />
      <BackToTop />
    </>,
    { admin: null, path },
  )
}

describe('BackToTop：回頂端', () => {
  it('往下超過一個螢幕高才出現，回到上方又隱藏', () => {
    renderPage()
    const button = screen.getByRole('button', { name: '回頂端' })
    expect(button.dataset.visible).toBe('false')

    scrollPage(window.innerHeight)
    expect(button.dataset.visible).toBe('false')
    scrollPage(window.innerHeight + 1)
    expect(button.dataset.visible).toBe('true')
    scrollPage(0)
    expect(button.dataset.visible).toBe('false')
  })

  it('按下後捲到頂端，焦點移到主要內容', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { user } = renderPage()
    scrollPage(window.innerHeight * 3)

    await user.click(screen.getByRole('button', { name: '回頂端' }))
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 })
    expect(document.activeElement?.id).toBe('main')
  })

  it('預約頁不顯示，避免遮住表單按鈕', () => {
    renderPage('/appointment')
    scrollPage(window.innerHeight * 3)
    expect(screen.queryByRole('button', { name: '回頂端' })).toBeNull()
  })
})
