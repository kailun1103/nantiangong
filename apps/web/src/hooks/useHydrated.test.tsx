// @vitest-environment happy-dom
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { useHydrated } from './useHydrated'

/*
 * useHydrated：伺服器先畫出的頁面在 React 接手（hydration）前回 false，接手後回 true；
 * 瀏覽器端換頁直接掛上的元件一開始就是 true（不會閃一下「載入中」）。
 */

let hydratedRoot: Root | undefined

afterEach(() => {
  if (hydratedRoot) act(() => hydratedRoot?.unmount())
  hydratedRoot = undefined
  cleanup()
  document.body.innerHTML = ''
})

/** 每次 render 記錄當下的值，驗證 hydration 期間與之後各是什麼 */
function Probe({ seen }: { seen: boolean[] }) {
  const hydrated = useHydrated()
  seen.push(hydrated)
  return <p>{hydrated ? '已接手' : '尚未接手'}</p>
}

describe('useHydrated', () => {
  it('伺服器輸出時為 false', () => {
    expect(renderToString(<Probe seen={[]} />)).toContain('尚未接手')
  })

  it('hydration 時先沿用伺服器的 false（與伺服器輸出一致，不會 mismatch），接手完成後變成 true', async () => {
    const container = document.createElement('div')
    container.innerHTML = renderToString(<Probe seen={[]} />)
    document.body.append(container)
    const seen: boolean[] = []
    const recoverableErrors: unknown[] = []

    await act(async () => {
      hydratedRoot = hydrateRoot(container, <Probe seen={seen} />, { onRecoverableError: (error) => recoverableErrors.push(error) })
    })

    expect(seen[0]).toBe(false)
    expect(seen.at(-1)).toBe(true)
    expect(container.textContent).toBe('已接手')
    expect(recoverableErrors).toEqual([])
  })

  it('瀏覽器端直接掛上（例如換頁進入）時第一次 render 就是 true', () => {
    const seen: boolean[] = []
    render(<Probe seen={seen} />)
    expect(seen).toEqual([true])
    expect(screen.getByText('已接手')).toBeTruthy()
  })
})
