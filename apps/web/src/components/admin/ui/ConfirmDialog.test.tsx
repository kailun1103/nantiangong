// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { emulateBrowserFocus } from '../../../test-support/layout'
import ConfirmDialog from './ConfirmDialog'

beforeEach(emulateBrowserFocus)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const base = {
  title: '下架內容',
  description: '下架後官網不再顯示。',
  confirmLabel: '確認下架',
  onConfirm: () => undefined,
  onCancel: () => undefined,
}

describe('ConfirmDialog 初始焦點', () => {
  it('有原因欄位：開啟時焦點在欄位', () => {
    const { rerender } = render(<ConfirmDialog {...base} open={false} reason={{ label: '下架原因' }} />)
    rerender(<ConfirmDialog {...base} open reason={{ label: '下架原因' }} />)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: /下架原因/ }))
  })

  it.each(['default', 'danger'] as const)('沒有原因欄位（%s）：開啟時焦點在取消，避免一開啟就按 Enter 誤觸', (tone) => {
    const { rerender } = render(<ConfirmDialog {...base} tone={tone} open={false} />)
    rerender(<ConfirmDialog {...base} tone={tone} open />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '取消' }))
  })

  it('開啟後呼叫端重新渲染（每次傳新的 reason 物件、說明載入完成）不會把焦點拉回原因欄位', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ConfirmDialog {...base} open={false} reason={{ label: '下架原因' }} />)
    rerender(<ConfirmDialog {...base} open reason={{ label: '下架原因' }} />)
    await user.tab()
    await user.tab()
    const confirm = screen.getByRole('button', { name: '確認下架' })
    expect(document.activeElement).toBe(confirm)

    // 例如 WorkflowActions 的「影響幾筆預約」載入完成：description 更新，reason 是新的物件
    rerender(<ConfirmDialog {...base} open reason={{ label: '下架原因' }} description="下架後官網不再顯示；影響 3 筆預約。" />)
    expect(document.activeElement).toBe(confirm)
  })
})

describe('ConfirmDialog 原因字數', () => {
  // 原因欄位（預約取消／不受理 500、下架與封存 300）的字數與後端相同：emoji 算 1 字（見 lib/textLength）
  it('剛好上限的 emoji：字數顯示 300／300、不提示並送出去除前後空白的原因；多 1 個才提示', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const reason = { label: '下架原因', required: true, maxLength: 300 }
    const { rerender } = render(<ConfirmDialog {...base} onConfirm={onConfirm} open={false} reason={reason} />)
    rerender(<ConfirmDialog {...base} onConfirm={onConfirm} open reason={reason} />)
    const field = screen.getByRole('textbox', { name: /下架原因/ })
    const confirm = screen.getByRole('button', { name: '確認下架' })

    fireEvent.change(field, { target: { value: ` ${'🙏'.repeat(300)}\n` } })
    expect(screen.getByText('300／300')).toBeTruthy()
    await user.click(confirm)
    expect(screen.queryByText('下架原因請在 300 字以內')).toBeNull()
    expect(field.getAttribute('aria-invalid')).toBeNull()
    expect(onConfirm).toHaveBeenCalledWith('🙏'.repeat(300))

    fireEvent.change(field, { target: { value: '🙏'.repeat(301) } })
    expect(screen.getByText('301／300')).toBeTruthy()
    await user.click(confirm)
    expect(screen.getByText('下架原因請在 300 字以內')).toBeTruthy()
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('❤️（字後接 U+FE0F）算 1 字', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const reason = { label: '原因', required: true, maxLength: 500 }
    const { rerender } = render(<ConfirmDialog {...base} confirmLabel="取消預約" onConfirm={onConfirm} open={false} reason={reason} />)
    rerender(<ConfirmDialog {...base} confirmLabel="取消預約" onConfirm={onConfirm} open reason={reason} />)
    fireEvent.change(screen.getByRole('textbox', { name: /原因/ }), { target: { value: '❤\uFE0F'.repeat(500) } })
    expect(screen.getByText('500／500')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '取消預約' }))
    expect(onConfirm).toHaveBeenCalledWith('❤\uFE0F'.repeat(500))
  })
})
