// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ServiceScheduleInput } from '../model/payloads'
import ServiceScheduleField from './ServiceScheduleField'

/* 節日與日期表：整批貼日期、換年份、看不懂的日期、增刪節日與移除 */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T04:00:00Z') })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const group = (name: string, dates: string[] = []) => ({ name, audience: '', summary: '', description: '', dates })
const scheduleOf = (groups: ServiceScheduleInput['groups']): ServiceScheduleInput => ({ title: '', note: '', groups, annualSignup: '' })

function renderField(initial: ServiceScheduleInput | null) {
  let current = initial
  let replace: (value: ServiceScheduleInput | null) => void = () => undefined
  function Harness() {
    const [value, setValue] = useState(initial)
    replace = setValue
    return (
      <ServiceScheduleField
        value={value}
        onChange={(next) => {
          current = next
          setValue(next)
        }}
        errors={{}}
      />
    )
  }
  render(<Harness />)
  return { value: () => current, replace: (value: ServiceScheduleInput | null) => replace(value) }
}

const datesBox = (index = 0) => screen.getAllByLabelText(/^日期(?!的|表)/)[index] as HTMLTextAreaElement
const yearSelect = () => screen.getByLabelText('日期的年份') as HTMLSelectElement
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

describe('ServiceScheduleField', () => {
  it('加入後選年份、整批貼上日期，存成該年的日期；輸入的原文不被改寫', () => {
    const { value } = renderField(null)
    click('加入節日與日期表')
    fireEvent.change(yearSelect(), { target: { value: '2027' } })
    fireEvent.change(datesBox(), { target: { value: '3/25\n2/25\n' } })
    expect(value()?.groups[0]?.dates).toEqual(['2027-02-25', '2027-03-25'])
    expect(datesBox().value).toBe('3/25\n2/25\n')
  })

  it('看不懂的日期列出來且不存入，其他日期照常保存', () => {
    const { value } = renderField(scheduleOf([group('麒麟日')]))
    fireEvent.change(yearSelect(), { target: { value: '2027' } })
    fireEvent.change(datesBox(), { target: { value: '2/25\n2/30' } })
    expect(value()?.groups[0]?.dates).toEqual(['2027-02-25'])
    expect(screen.getByText('這些日期無法辨識，沒有存入：2/30')).toBeTruthy()
    expect(datesBox().getAttribute('aria-invalid')).toBe('true')
  })

  it('換年份時月日不變，跨年的日期一起移動', () => {
    const { value } = renderField(scheduleOf([group('麒麟日', ['2027-02-25', '2028-01-19']), group('鳳凰日', ['2027-03-15'])]))
    expect(yearSelect().value).toBe('2027')
    expect(datesBox().value).toBe('2/25\n2028/1/19')
    fireEvent.change(yearSelect(), { target: { value: '2028' } })
    expect(value()?.groups.map((item) => item.dates)).toEqual([['2028-02-25', '2029-01-19'], ['2028-03-15']])
    expect(datesBox().value).toBe('2/25\n2029/1/19')
  })

  it('內容從外面換掉（例如載入另一個版本）時，文字框跟著更新', () => {
    const { replace } = renderField(scheduleOf([group('麒麟日', ['2027-02-25'])]))
    fireEvent.change(datesBox(), { target: { value: '2/25\n3/25' } })
    vi.useRealTimers()
    replace(scheduleOf([group('麒麟日', ['2027-04-22'])]))
    return vi.waitFor(() => expect(datesBox().value).toBe('4/22'))
  })

  it('節日可新增、排序與刪除，日期跟著節日走', () => {
    const { value } = renderField(scheduleOf([group('麒麟日', ['2027-02-25']), group('鳳凰日', ['2027-03-15'])]))
    click('下移第 1 個節日')
    expect(value()?.groups.map((item) => item.name)).toEqual(['鳳凰日', '麒麟日'])
    expect(datesBox(0).value).toBe('3/15')
    click('刪除第 1 個節日')
    expect(value()?.groups.map((item) => item.name)).toEqual(['麒麟日'])
    expect(datesBox(0).value).toBe('2/25')
    click('新增節日')
    expect(value()?.groups).toHaveLength(2)
  })

  it('移除整個日期表前要確認', () => {
    const { value } = renderField(scheduleOf([group('麒麟日')]))
    click('移除整個日期表')
    const dialog = screen.getByRole('dialog')
    expect(value()?.groups).toHaveLength(1)
    fireEvent.click(within(dialog).getByRole('button', { name: '移除' }))
    expect(value()).toBeNull()
    expect(screen.getByRole('button', { name: '加入節日與日期表' })).toBeTruthy()
  })
})
