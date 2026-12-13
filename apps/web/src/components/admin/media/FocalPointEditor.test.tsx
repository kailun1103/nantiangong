// @vitest-environment happy-dom
import { useState, type ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CropFrame } from './mediaFormat'
import FocalPointEditor from './FocalPointEditor'

/*
 * 焦點編輯：在圖片上點選、拖曳，或用「水平焦點」「垂直焦點」兩個滑桿設定焦點。
 * 滑桿是原生 range 輸入框，方向鍵每次加減一個 step（0.01）由瀏覽器處理；
 * 測試環境無法模擬原生方向鍵，所以這裡檢查滑桿的範圍、步進、說明與 change 後送出的值。
 */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type Props = ComponentProps<typeof FocalPointEditor>

function renderEditor(overrides: Partial<Props> = {}) {
  const onChange = vi.fn<Props['onChange']>()
  const utils = render(<FocalPointEditor src="/media/m1/preview.webp" focalX={0.3} focalY={0.6} onChange={onChange} imageLabel="山門" {...overrides} />)
  return { ...utils, onChange }
}

/** 受控：onChange 後把新的焦點傳回元件（與表單實際使用方式相同） */
function Harness({ onChange, ...props }: Omit<Props, 'focalX' | 'focalY'>) {
  const [focal, setFocal] = useState({ focalX: 0.5, focalY: 0.5 })
  return (
    <FocalPointEditor
      {...props}
      focalX={focal.focalX}
      focalY={focal.focalY}
      onChange={(next) => {
        setFocal(next)
        onChange(next)
      }}
    />
  )
}

const slider = (name: string) => screen.getByRole('slider', { name }) as HTMLInputElement
const image = () => screen.getByRole('img', { name: '焦點設定：山門' }) as HTMLImageElement
/** 點選區域：包住圖片、接收 pointer 事件的容器 */
const surface = () => image().parentElement as HTMLElement
/** 焦點標記（圓點）：以 left/top 百分比定位 */
const marker = () => surface().querySelector('span.rounded-full') as HTMLElement

/** 圖片在畫面上的位置：左上角 (100, 50)，寬 200、高 100 */
function placeImage() {
  vi.spyOn(image(), 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 100, y: 50, width: 200, height: 100 }))
}

/** 模擬圖片載入完成並取得原始寬高 */
function loadImage(width: number, height: number) {
  Object.defineProperty(image(), 'naturalWidth', { configurable: true, value: width })
  Object.defineProperty(image(), 'naturalHeight', { configurable: true, value: height })
  fireEvent.load(image())
}

describe('FocalPointEditor 滑桿（鍵盤操作）', () => {
  it('兩個滑桿範圍 0–1、步進 0.01，以百分比朗讀並關聯說明文字', () => {
    renderEditor()
    const x = slider('水平焦點')
    expect(x.type).toBe('range')
    expect([x.min, x.max, x.step]).toEqual(['0', '1', '0.01'])
    expect(x.value).toBe('0.3')
    expect(x.getAttribute('aria-valuetext')).toBe('30%')
    expect(document.getElementById(x.getAttribute('aria-describedby') ?? '')?.textContent).toBe('0 為最左、1 為最右')

    const y = slider('垂直焦點')
    expect(y.value).toBe('0.6')
    expect(y.getAttribute('aria-valuetext')).toBe('60%')
    expect(document.getElementById(y.getAttribute('aria-describedby') ?? '')?.textContent).toBe('0 為最上、1 為最下')
    // 畫面上也顯示百分比
    expect(screen.getByText('30%')).toBeTruthy()
    expect(screen.getByText('60%')).toBeTruthy()
  })

  it('調整水平滑桿只改水平焦點，垂直焦點保持原值', () => {
    const { onChange } = renderEditor()
    fireEvent.change(slider('水平焦點'), { target: { value: '0.31' } })
    expect(onChange).toHaveBeenLastCalledWith({ focalX: 0.31, focalY: 0.6 })
    fireEvent.change(slider('垂直焦點'), { target: { value: '0.59' } })
    expect(onChange).toHaveBeenLastCalledWith({ focalX: 0.3, focalY: 0.59 })
  })

  it('可用 Tab 依序移到水平、垂直滑桿，再到額外的控制項', async () => {
    const user = userEvent.setup()
    renderEditor({ controls: <button type="button">放大倍率</button> })
    await user.tab()
    expect(document.activeElement).toBe(slider('水平焦點'))
    await user.tab()
    expect(document.activeElement).toBe(slider('垂直焦點'))
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '放大倍率' }))
  })

  it('受控使用：調整後滑桿、朗讀文字與圖上標記都跟著更新', () => {
    const onChange = vi.fn<Props['onChange']>()
    render(<Harness src="/media/m1/preview.webp" imageLabel="山門" onChange={onChange} />)
    expect(marker().style.left).toBe('50%')
    fireEvent.change(slider('垂直焦點'), { target: { value: '0.2' } })
    expect(onChange).toHaveBeenLastCalledWith({ focalX: 0.5, focalY: 0.2 })
    expect(slider('垂直焦點').getAttribute('aria-valuetext')).toBe('20%')
    expect(marker().style.top).toBe('20%')
    expect(marker().style.left).toBe('50%')
  })

  it('超出範圍或無效的焦點值顯示為最接近的有效值', () => {
    renderEditor({ focalX: 1.4, focalY: Number.NaN })
    expect(slider('水平焦點').value).toBe('1')
    expect(slider('水平焦點').getAttribute('aria-valuetext')).toBe('100%')
    expect(slider('垂直焦點').getAttribute('aria-valuetext')).toBe('50%')
    expect(marker().style.left).toBe('100%')
    expect(marker().style.top).toBe('50%')
  })

  it('停用時滑桿不能操作', () => {
    renderEditor({ disabled: true })
    expect(slider('水平焦點').disabled).toBe(true)
    expect(slider('垂直焦點').disabled).toBe(true)
  })
})

describe('FocalPointEditor 點選與拖曳圖片', () => {
  it('圖片的替代文字說明正在設定哪張圖的焦點；沒給名稱時為裝飾圖', () => {
    renderEditor()
    expect(image().getAttribute('src')).toBe('/media/m1/preview.webp')
    cleanup()
    renderEditor({ imageLabel: undefined })
    expect(screen.queryByRole('img')).toBeNull()
    expect(document.querySelector('img')?.getAttribute('alt')).toBe('')
  })

  it('點選圖片：以點選位置相對圖片的比例設定焦點', () => {
    const { onChange } = renderEditor()
    placeImage()
    fireEvent.pointerDown(surface(), { pointerId: 1, clientX: 150, clientY: 75 })
    expect(onChange).toHaveBeenLastCalledWith({ focalX: 0.25, focalY: 0.25 })
  })

  it('拖曳時持續更新、放開後不再更新；拖到圖片外時停在邊緣', () => {
    const { onChange } = renderEditor()
    placeImage()
    fireEvent.pointerMove(surface(), { pointerId: 1, clientX: 200, clientY: 100 })
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.pointerDown(surface(), { pointerId: 1, clientX: 200, clientY: 100 })
    expect(onChange).toHaveBeenLastCalledWith({ focalX: 0.5, focalY: 0.5 })
    fireEvent.pointerMove(surface(), { pointerId: 1, clientX: 400, clientY: 0 })
    expect(onChange).toHaveBeenLastCalledWith({ focalX: 1, focalY: 0 })
    fireEvent.pointerUp(surface(), { pointerId: 1 })
    fireEvent.pointerMove(surface(), { pointerId: 1, clientX: 120, clientY: 60 })
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('停用時點選圖片不改變焦點', () => {
    const { onChange } = renderEditor({ disabled: true })
    placeImage()
    fireEvent.pointerDown(surface(), { pointerId: 1, clientX: 150, clientY: 75 })
    fireEvent.pointerMove(surface(), { pointerId: 1, clientX: 160, clientY: 80 })
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('FocalPointEditor 版面範圍框', () => {
  const FRAMES: CropFrame[] = [
    { key: 'square', label: '方圖', css: '1 / 1', primary: true },
    { key: 'hero', label: '橫幅', css: '16 / 9', primary: false },
  ]

  it('圖片載入取得寬高前不畫框；載入後依焦點畫出各版面看得到的範圍並加上說明', () => {
    const { container } = renderEditor({ focalX: 0.5, focalY: 0.5, frames: FRAMES })
    expect(screen.queryByText('方圖')).toBeNull()
    expect(screen.queryByText(/白框內是官網各版面實際顯示的範圍/)).toBeNull()

    // 16:9 的原圖放進 1:1 的版面：左右各裁掉一部分，只看得到中間 56.25%
    loadImage(1600, 900)
    expect(screen.getByText('方圖').style.left).toBe('21.875%')
    expect(screen.getByText('橫幅')).toBeTruthy()
    expect(screen.getByText(/白框內是官網各版面實際顯示的範圍/)).toBeTruthy()
    const outlines = Array.from(container.querySelectorAll('svg > rect[stroke="white"]'))
    expect(outlines.map((rect) => [rect.getAttribute('x'), rect.getAttribute('width'), rect.getAttribute('height')])).toEqual([
      ['21.875', '56.25', '100'],
      ['0', '100', '100'],
    ])
  })

  it('焦點移到最右邊時，方圖框也貼齊右邊；放大兩倍時框縮小一半', () => {
    const { container, rerender, onChange } = renderEditor({ focalX: 1, focalY: 0.5, frames: FRAMES.slice(0, 1) })
    loadImage(1600, 900)
    const outline = () => container.querySelector('svg > rect[stroke="white"]') as Element
    expect([outline().getAttribute('x'), outline().getAttribute('width')]).toEqual(['43.75', '56.25'])

    rerender(<FocalPointEditor src="/media/m1/preview.webp" focalX={1} focalY={0.5} onChange={onChange} imageLabel="山門" frames={FRAMES.slice(0, 1)} zoom={2} />)
    expect([outline().getAttribute('x'), outline().getAttribute('y'), outline().getAttribute('width'), outline().getAttribute('height')]).toEqual([
      '71.875',
      '25',
      '28.125',
      '50',
    ])
  })
})
