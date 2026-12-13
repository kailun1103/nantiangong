// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { combineDateTime } from '../../lib/date'
import { renderWithProviders } from '../../test-support/render'
import type { AppointmentReceipt, BookableService, SlotOption } from './api'
import DoneScreen from './DoneScreen'
import FieldError from './FieldError'
import { EMPTY_DRAFT, type AppointmentDraft, type ContactKey, type Errors } from './form'
import StepContact from './StepContact'
import Stepper from './Stepper'
import StepReview from './StepReview'
import StepService from './StepService'

afterEach(cleanup)

const services: BookableService[] = [
  { serviceId: 'svc-1', slug: 'buyun', name: '補運祭改', mark: '運', tagline: '', specialDateOnly: false, allowMultiSlot: false },
  { serviceId: 'svc-2', slug: 'tianshe', name: '天赦日補運', mark: '赦', tagline: '', specialDateOnly: true, allowMultiSlot: false },
]

/** 台北 date 的 start 起一小時的時段 */
function hourSlot(id: string, date: string, start: string): SlotOption {
  const startsAt = combineDateTime(date, start)
  const endsAt = new Date(startsAt.getTime() + 60 * 60_000)
  const endHour = String(Number(start.slice(0, 2)) + 1).padStart(2, '0')
  return {
    id,
    date,
    start,
    end: `${endHour}:${start.slice(3)}`,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    state: 'available',
    remaining: 1,
  }
}

/** 螢幕閱讀器會讀到的文字：略過 aria-hidden 的部分（sr-only 只是視覺上隱藏，仍會讀到） */
function spokenText(element: Element): string {
  const clone = element.cloneNode(true) as Element
  clone.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove())
  return clone.textContent ?? ''
}

describe('Stepper 步驟列', () => {
  it('目前步驟以 aria-current="step" 標示；每一步都讀得到「第幾步、共幾步」與步驟名稱，已完成與目前步驟另有報讀文字', () => {
    render(<Stepper current={2} />)
    const items = within(screen.getByRole('list', { name: '預約步驟' })).getAllByRole('listitem')
    expect(items).toHaveLength(4)
    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual([null, null, 'step', null])
    // 畫面上的數字只是視覺標示（aria-hidden），不會和「第 n 步」重複讀
    expect(items.map(spokenText)).toEqual([
      '第 1 步，共 4 步：選擇服務（已完成）',
      '第 2 步，共 4 步：日期時段（已完成）',
      '第 3 步，共 4 步：聯絡資料（目前步驟）',
      '第 4 步，共 4 步：確認資料',
    ])
  })

  it('手機版的步驟名稱只在視覺上隱藏（sr-only），不是 display:none，螢幕閱讀器仍讀得到；寬螢幕照常顯示', () => {
    render(<Stepper current={0} />)
    const label = screen.getByText('選擇服務')
    const classes = label.className.split(/\s+/)
    expect(classes).toContain('sr-only')
    expect(classes).toContain('sm:not-sr-only')
    expect(classes).not.toContain('hidden')
    // 畫面上的數字仍顯示，只是不讀
    const number = within(screen.getAllByRole('listitem')[0]).getByText('1')
    expect(number.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('FieldError 欄位錯誤', () => {
  it('沒有訊息時不渲染；有訊息時以指定 id 渲染，供欄位的 aria-describedby 參照', () => {
    const { container, rerender } = render(<FieldError id="err-x" />)
    expect(container.innerHTML).toBe('')
    rerender(<FieldError id="err-x" message="請填寫姓名" />)
    const message = screen.getByText('請填寫姓名')
    expect(message.id).toBe('err-x')
  })
})

describe('StepService 選擇服務', () => {
  it('沒有可預約的服務時，不顯示選項，改提供 LINE 與電話聯絡入口', () => {
    renderWithProviders(<StepService services={[]} value="" preselected={false} onChange={() => {}} />, { admin: null })
    expect(screen.getByText('目前沒有開放線上預約的服務')).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByRole('link', { name: /LINE 諮詢/ }).getAttribute('href')).toBe('https://line.me/R/ti/p/@test-temple')
    expect(screen.getByRole('link', { name: /撥打電話 02-2345-6789/ }).getAttribute('href')).toBe('tel:+886223456789')
  })

  it('列出服務選項，特定日期服務另有說明；點選後回傳服務 id', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<StepService services={services} value="" preselected={false} onChange={onChange} />)
    const group = screen.getByRole('group', { name: '選擇服務項目' })
    const radios = within(group).getAllByRole('radio')
    expect(radios).toHaveLength(2)
    expect(radios.every((radio) => !(radio as HTMLInputElement).checked)).toBe(true)
    expect(screen.getByRole('radio', { name: /天赦日補運/ }).closest('label')?.textContent).toContain('僅於宮方排定的特定日期辦理')
    expect(screen.queryByText(/已依您剛才瀏覽的服務預先選好/)).toBeNull()

    await user.click(screen.getByRole('radio', { name: /補運祭改/ }))
    expect(onChange).toHaveBeenCalledWith('svc-1')
  })

  it('從服務頁帶入時顯示已預選的提示，並勾選該服務', () => {
    render(<StepService services={services} value="svc-2" preselected onChange={() => {}} />)
    expect(screen.getByText('已依您剛才瀏覽的服務預先選好，可以直接下一步或改選。')).toBeTruthy()
    expect((screen.getByRole('radio', { name: /天赦日補運/ }) as HTMLInputElement).checked).toBe(true)
  })

  it('步驟標題是 h2（放在 legend 裡），與其他步驟一致，可用標題跳讀；選項群組的名稱仍是「選擇服務項目」', () => {
    render(<StepService services={services} value="" preselected={false} onChange={() => {}} />)
    const heading = screen.getByRole('heading', { name: '選擇服務項目', level: 2 })
    expect(heading.closest('legend')).toBeTruthy()
    // 換到這一步時焦點會移到標題，所以標題可以用程式取得焦點（但不在 Tab 順序裡）
    expect(heading.getAttribute('tabindex')).toBe('-1')
    expect(screen.getByRole('group', { name: '選擇服務項目' })).toBeTruthy()
  })

  it('有錯誤時顯示訊息，並以 aria-describedby 關聯到選項群組', () => {
    render(<StepService services={services} value="" preselected={false} error="請選擇服務項目" onChange={() => {}} />)
    const group = screen.getByRole('group', { name: '選擇服務項目' })
    expect(group.getAttribute('aria-describedby')).toBe('err-service')
    expect(document.getElementById('err-service')?.textContent).toBe('請選擇服務項目')
  })

  it('可用方向鍵在服務選項間移動並選取', async () => {
    const user = userEvent.setup()
    function Harness() {
      const [value, setValue] = useState('svc-1')
      return <StepService services={services} value={value} preselected={false} onChange={setValue} />
    }
    render(<Harness />)
    const first = screen.getByRole('radio', { name: /補運祭改/ })
    first.focus()
    await user.keyboard('{ArrowDown}')
    const second = screen.getByRole('radio', { name: /天赦日補運/ }) as HTMLInputElement
    expect(second.checked).toBe(true)
    expect(document.activeElement).toBe(second)
  })
})

describe('StepContact 聯絡資料', () => {
  function ContactHarness({ errors = {}, onChange = () => {} }: { errors?: Errors; onChange?: (key: ContactKey, value: string) => void }) {
    const [data, setData] = useState<AppointmentDraft>(EMPTY_DRAFT)
    return (
      <StepContact
        data={data}
        errors={errors}
        onChange={(key, value) => {
          onChange(key, value)
          setData((d) => ({ ...d, [key]: value }))
        }}
      />
    )
  }

  it('姓名與電話標示必填（aria-required），LINE ID 與備註為選填', () => {
    render(<ContactHarness />)
    const name = screen.getByRole('textbox', { name: /姓名/ })
    const phone = screen.getByRole('textbox', { name: /聯絡電話/ })
    const lineId = screen.getByRole('textbox', { name: /LINE ID/ })
    const note = screen.getByRole('textbox', { name: /備註/ })
    expect(name.getAttribute('aria-required')).toBe('true')
    expect(phone.getAttribute('aria-required')).toBe('true')
    expect(lineId.hasAttribute('aria-required')).toBe(false)
    expect(note.hasAttribute('aria-required')).toBe(false)
    expect(phone.getAttribute('type')).toBe('tel')
    // 格式說明一直關聯在電話欄位，沒有錯誤時不標示 aria-invalid
    expect(phone.getAttribute('aria-describedby')).toBe('hint-phone')
    expect(phone.hasAttribute('aria-invalid')).toBe(false)
  })

  it('錯誤訊息顯示在欄位下方，欄位標示 aria-invalid 並以 aria-describedby 讀出錯誤與格式說明', () => {
    render(<ContactHarness errors={{ name: '請填寫姓名', phone: '電話格式不正確，例如 0912-345-678 或 02-2345-6789' }} />)
    const name = screen.getByRole('textbox', { name: /姓名/ })
    const phone = screen.getByRole('textbox', { name: /聯絡電話/ })
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect(name.getAttribute('aria-describedby')).toBe('err-name')
    expect(document.getElementById('err-name')?.textContent).toBe('請填寫姓名')
    expect(phone.getAttribute('aria-invalid')).toBe('true')
    expect(phone.getAttribute('aria-describedby')).toBe('err-phone hint-phone')
    expect(document.getElementById('err-phone')?.textContent).toContain('電話格式不正確')
    // 沒有錯誤的欄位不受影響
    expect(screen.getByRole('textbox', { name: /LINE ID/ }).hasAttribute('aria-invalid')).toBe(false)
  })

  it('輸入時逐欄回報變更', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<ContactHarness onChange={onChange} />)
    await user.type(screen.getByRole('textbox', { name: /姓名/ }), '王')
    await user.type(screen.getByRole('textbox', { name: /聯絡電話/ }), '09')
    expect(onChange).toHaveBeenCalledWith('name', '王')
    expect(onChange).toHaveBeenLastCalledWith('phone', '09')
    expect((screen.getByRole('textbox', { name: /聯絡電話/ }) as HTMLInputElement).value).toBe('09')
  })

  it('備註字數以字元計（罕用字算 1 字），前後空白不計', async () => {
    const user = userEvent.setup()
    render(<ContactHarness />)
    expect(screen.getByText('0／300')).toBeTruthy()
    const note = screen.getByRole('textbox', { name: /備註/ })
    await user.click(note)
    await user.paste('  𠀋祈福  ')
    expect(screen.getByText('3／300')).toBeTruthy()
    expect(note.getAttribute('aria-describedby')).toBe('note-count')
  })
})

describe('StepReview 確認資料', () => {
  const draft: AppointmentDraft = {
    ...EMPTY_DRAFT,
    serviceId: 'svc-1',
    date: '2026-12-20',
    slotId: 's-10',
    slotCount: 2,
    name: '  王小明 ',
    phone: '0912345678',
    lineId: '',
    note: '',
  }
  const range = [hourSlot('s-10', '2026-12-20', '10:00'), hourSlot('s-11', '2026-12-20', '11:00')]

  function value(label: string): string | null | undefined {
    const term = screen.getAllByRole('term').find((dt) => dt.textContent === label)
    return term?.nextElementSibling?.textContent
  }

  it('列出服務、日期、整段時段與聯絡資料；電話以易讀格式顯示，未填的選填欄位標示「未填寫」', () => {
    render(<StepReview data={draft} service={services[0]} slots={range} locked={false} onEdit={() => {}} />)
    expect(value('服務')).toBe('補運祭改')
    expect(value('日期')).toBe('2026年12月20日（日）')
    expect(value('時段')).toBe('10:00–12:00（共 2 小時）')
    expect(value('姓名')).toBe('王小明')
    expect(value('電話')).toBe('0912-345-678')
    expect(value('LINE ID')).toBe('未填寫')
    expect(value('備註')).toBe('未填寫')
  })

  it('「修改」按鈕帶回對應步驟；名稱含區塊名稱，螢幕報讀可分辨', async () => {
    const onEdit = vi.fn()
    const user = userEvent.setup()
    render(<StepReview data={draft} service={services[0]} slots={range} locked={false} onEdit={onEdit} />)
    await user.click(screen.getByRole('button', { name: /^修改\s*服務項目$/ }))
    await user.click(screen.getByRole('button', { name: /^修改\s*日期時段$/ }))
    await user.click(screen.getByRole('button', { name: /^修改\s*聯絡資料$/ }))
    expect(onEdit.mock.calls).toEqual([[0], [1], [2]])
  })

  it('送出中鎖定：所有「修改」按鈕停用', () => {
    render(<StepReview data={draft} service={services[0]} slots={range} locked onEdit={() => {}} />)
    const buttons = screen.getAllByRole('button', { name: /^修改/ })
    expect(buttons).toHaveLength(3)
    expect(buttons.every((button) => button.hasAttribute('disabled'))).toBe(true)
  })

  it('時段已查不到時顯示「未填寫」，不顯示錯誤的時間', () => {
    render(<StepReview data={{ ...draft, slotCount: 1 }} service={services[0]} slots={undefined} locked={false} onEdit={() => {}} />)
    expect(value('時段')).toBe('未填寫')
  })
})

describe('DoneScreen 送出成功', () => {
  const receipt: AppointmentReceipt = {
    reference: 'NTG-20261220-ABCD',
    status: 'PENDING',
    serviceName: '命盤論事',
    date: '2026-12-20',
    start: '10:00',
    end: '13:00',
    startsAt: '2026-12-20T02:00:00.000Z',
    endsAt: '2026-12-20T05:00:00.000Z',
    slotCount: 3,
  }

  it('顯示申請編號、服務、日期、整段時間與「待宮方確認」，並提供聯絡入口', () => {
    renderWithProviders(<DoneScreen receipt={receipt} onRestart={() => {}} />, { admin: null })
    expect(screen.getByRole('heading', { name: '待宮方確認' })).toBeTruthy()
    const values = Object.fromEntries(screen.getAllByRole('term').map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]))
    expect(values).toEqual({
      申請編號: 'NTG-20261220-ABCD',
      服務: '命盤論事',
      日期: '2026年12月20日（日）',
      時段: '10:00–13:00（共 3 小時）',
      狀態: '待宮方確認',
    })
    expect(screen.getByRole('link', { name: /LINE 諮詢/ })).toBeTruthy()
  })

  it('單一時段不加總長度；按「再申請一筆預約」重新開始', async () => {
    const onRestart = vi.fn()
    const { user } = renderWithProviders(
      <DoneScreen receipt={{ ...receipt, end: '11:00', endsAt: '2026-12-20T03:00:00.000Z', slotCount: 1 }} onRestart={onRestart} />,
      { admin: null },
    )
    const time = screen.getAllByRole('term').find((dt) => dt.textContent === '時段')
    expect(time?.nextElementSibling?.textContent).toBe('10:00–11:00')
    await user.click(screen.getByRole('button', { name: '再申請一筆預約' }))
    expect(onRestart).toHaveBeenCalledTimes(1)
  })
})
