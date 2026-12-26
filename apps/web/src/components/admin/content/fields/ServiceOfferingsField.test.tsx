// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ServiceOfferingInput, ServiceOfferingsInput } from '../model/payloads'
import ServiceOfferingsField from './ServiceOfferingsField'

/* 項目格子：加入、填寫、排序、刪除與移除全部。選圖欄位另有自己的測試，這裡只看照片有沒有跟著格子走 */

vi.mock('./ContentMediaPicker', () => ({
  default: ({ value }: { value: { mediaId: string } | null }) => <span data-testid="photo">{value?.mediaId ?? '沒有照片'}</span>,
}))

afterEach(cleanup)

const photo = { mediaId: 'm1', alt: '', focalX: 0.5, focalY: 0.5, zoom: 1 }
const item = (name: string, patch: Partial<ServiceOfferingInput> = {}): ServiceOfferingInput => ({ name, description: '', when: '', fee: '', image: null, ...patch })
const offerings = (items: ServiceOfferingInput[]): ServiceOfferingsInput => ({ title: '', placement: 'TOP', items })

function renderField(initial: ServiceOfferingsInput | null, errors: Record<string, string> = {}) {
  let current = initial
  function Harness() {
    const [value, setValue] = useState(initial)
    return (
      <ServiceOfferingsField
        value={value}
        onChange={(next) => {
          current = next
          setValue(next)
        }}
        errors={errors}
      />
    )
  }
  render(<Harness />)
  return () => current
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const names = (value: ServiceOfferingsInput | null) => value?.items.map((entry) => entry.name)
const confirm = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))

describe('ServiceOfferingsField', () => {
  it('加入後填名稱、辦理日期、費用與位置', () => {
    const value = renderField(null)
    click('加入項目格子')
    expect(screen.getByText('沒有名稱，官網不顯示')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/^名稱/), { target: { value: '造庫法事' } })
    fireEvent.change(screen.getByLabelText(/^辦理日期/), { target: { value: '每月初一' } })
    fireEvent.change(screen.getByLabelText(/^費用/), { target: { value: '洽詢' } })
    fireEvent.change(screen.getByLabelText('顯示位置'), { target: { value: 'BOTTOM' } })
    expect(value()).toEqual({ title: '', placement: 'BOTTOM', items: [item('造庫法事', { when: '每月初一', fee: '洽詢' })] })
    expect(screen.queryByText('沒有名稱，官網不顯示')).toBeNull()
  })

  it('排序時整格一起移動，照片跟著走；最多 12 格', () => {
    const value = renderField(offerings([item('甲', { image: photo }), item('乙')]))
    click('下移第 1 格')
    expect(names(value())).toEqual(['乙', '甲'])
    expect(screen.getAllByTestId('photo').map((node) => node.textContent)).toEqual(['沒有照片', 'm1'])
    for (let i = 0; i < 10; i++) click('新增一格')
    expect(value()?.items).toHaveLength(12)
    expect((screen.getByRole('button', { name: '新增一格' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('空白的格子直接刪除；填過的先確認，取消就保留', () => {
    const value = renderField(offerings([item('甲'), item('')]))
    click('刪除第 2 格')
    expect(names(value())).toEqual(['甲'])
    click('刪除第 1 格')
    confirm('取消')
    expect(names(value())).toEqual(['甲'])
    click('刪除第 1 格')
    confirm('刪除')
    expect(names(value())).toEqual([])
  })

  it('移除全部格子前要確認', () => {
    const value = renderField(offerings([item('甲')]))
    click('移除全部格子')
    expect(names(value())).toEqual(['甲'])
    confirm('移除')
    expect(value()).toBeNull()
    expect(screen.getByRole('button', { name: '加入項目格子' })).toBeTruthy()
  })

  it('某一格的錯誤顯示在那一格的名稱欄位', () => {
    renderField(offerings([item(''), item('', { fee: '洽詢' })]), { 'offerings.items.1.name': '名稱不可超過 40 字' })
    const inputs = screen.getAllByLabelText(/^名稱/)
    expect(inputs.map((input) => input.getAttribute('aria-invalid') === 'true')).toEqual([false, true])
  })
})
