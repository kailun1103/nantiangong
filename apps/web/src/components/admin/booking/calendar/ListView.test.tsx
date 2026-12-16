// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminSlot } from '../../../../hooks/admin/booking/types'
import { ListView } from './ListView'
import type { ListViewProps } from './types'

afterEach(cleanup)

const pad = (n: number) => String(n).padStart(2, '0')

function slot(id: string, date: string, startTime: string, extra: Partial<AdminSlot> = {}): AdminSlot {
  const hour = Number(startTime.slice(0, 2))
  return {
    id,
    date,
    startTime,
    endTime: `${pad(hour + 1)}:00`,
    startsAt: `${date}T${pad(hour - 8)}:00:00.000Z`,
    endsAt: `${date}T${pad(hour - 7)}:00:00.000Z`,
    capacity: 2,
    isOpen: true,
    internalNote: null,
    services: [{ id: 'svc-a', code: 'BUYUN', name: '補運祭改' }],
    activeCount: 0,
    remaining: 2,
    appointmentCount: 0,
    timeLocked: false,
    deletable: true,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  } as AdminSlot
}

const SLOTS: AdminSlot[] = [
  slot('a', '2026-12-04', '09:00', {
    activeCount: 1,
    remaining: 1,
    services: [
      { id: 'svc-a', code: 'BUYUN', name: '補運祭改' },
      { id: 'svc-b', code: 'SHOUJING', name: '收驚' },
    ],
  }),
  slot('b', '2026-12-04', '08:00', { activeCount: 2, remaining: 0 }),
  slot('c', '2026-12-02', '14:00', { isOpen: false, internalNote: '只給熟客' }),
]

function renderList(props: Partial<ListViewProps> = {}) {
  const onOpenSlot = vi.fn()
  const onNewSlot = vi.fn()
  const user = userEvent.setup()
  render(<ListView slots={SLOTS} selectedSlotId={null} onOpenSlot={onOpenSlot} onNewSlot={onNewSlot} {...props} />)
  return { user, onOpenSlot, onNewSlot }
}

const table = () => screen.getByRole('table', { name: '時段列表' })
const bodyRows = () => within(table()).getAllByRole('row').slice(1)

describe('ListView 列表', () => {
  it('依日期時間排列，各欄顯示時間、服務、已預約／名額、剩餘與內部說明', () => {
    renderList()
    const headers = within(table()).getAllByRole('columnheader')
    expect(headers.map((th) => th.textContent)).toEqual(['日期時間', '服務', '已預約／名額', '剩餘', '內部說明', '操作'])

    const cells = bodyRows().map((row) => within(row).getAllByRole('cell').slice(0, 5).map((td) => td.textContent))
    expect(cells).toEqual([
      ['12/2（三） 14:00–15:00', '補運祭改', '0／2', '關閉', '只給熟客'],
      ['12/4（五） 08:00–09:00', '補運祭改', '2／2', '已滿', '—'],
      ['12/4（五） 09:00–10:00', '補運祭改、收驚', '1／2', '剩 1 位', '—'],
    ])
  })

  it('剩餘是一般文字：已滿紅色、關閉灰色，不用標籤', () => {
    renderList()
    const remainCell = (row: HTMLElement) => within(row).getAllByRole('cell')[3]
    const [closed, full, open] = bodyRows()
    expect(remainCell(closed).className).toContain('text-ink-muted')
    expect(remainCell(full).className).toContain('text-vermilion-deep')
    expect(remainCell(open).classList.contains('text-ink')).toBe(true)
    expect(remainCell(open).children).toHaveLength(0)
  })

  it('「編輯」的名稱包含時段時間；按下開啟該時段；選取的列加底色', async () => {
    const { user, onOpenSlot } = renderList({ selectedSlotId: 'a' })
    const [, full, open] = bodyRows()
    expect(open.className).toContain('bg-[#fbf3f1]')
    expect(full.className).not.toContain('bg-[#fbf3f1]')
    await user.click(within(table()).getByRole('button', { name: '編輯 12/4（五） 09:00–10:00' }))
    expect(onOpenSlot).toHaveBeenCalledWith('a', '2026-12-04')
  })

  it('服務名稱整個不斷開，只在名稱之間換行', () => {
    renderList()
    const names = within(bodyRows()[2]).getAllByRole('cell')[1].querySelectorAll('.whitespace-nowrap')
    expect(Array.from(names, (el) => el.textContent)).toEqual(['補運祭改、', '收驚'])
  })

  it('手機（sm 以下）改成上下排列：第一行日期時間，第二行服務與名額，有內部說明時放第三行', async () => {
    const { user, onOpenSlot } = renderList({ selectedSlotId: 'a' })
    // 兩種版面以 CSS 切換：表格 sm 以上才顯示、清單 sm 以上隱藏
    const tableBox = table().closest('div')
    expect(tableBox?.classList.contains('hidden') && tableBox.classList.contains('sm:block')).toBe(true)
    const list = screen.getByRole('list', { name: '時段列表' })
    expect(list.className).toContain('sm:hidden')

    const items = within(list).getAllByRole('listitem')
    const lines = items.map((item) => Array.from(item.querySelectorAll('p'), (p) => p.textContent))
    expect(lines).toEqual([
      ['12/2（三） 14:00–15:00', '補運祭改已預約 0／2關閉', '只給熟客'],
      ['12/4（五） 08:00–09:00', '補運祭改已預約 2／2已滿'],
      ['12/4（五） 09:00–10:00', '補運祭改、收驚已預約 1／2剩 1 位'],
    ])
    expect(within(items[1]).getByText('已滿').className).toContain('text-vermilion-deep')
    expect(items[2].className).toContain('bg-[#fbf3f1]')
    expect(items[1].className).not.toContain('bg-[#fbf3f1]')

    await user.click(within(items[0]).getByRole('button', { name: '編輯 12/2（三） 14:00–15:00' }))
    expect(onOpenSlot).toHaveBeenCalledWith('c', '2026-12-02')
  })

  it('這個月沒有時段：顯示說明與「新增時段」', async () => {
    const { user, onNewSlot } = renderList({ slots: [] })
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.getByText('這個月沒有時段。')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '新增時段' }))
    expect(onNewSlot).toHaveBeenCalledTimes(1)
  })
})
