// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../../../test-support/render'
import {
  batchCreateSlots,
  bulkDeleteSlots,
  copySlot,
  createInternalSchedule,
  deleteInternalSchedule,
  deleteSlot,
  fetchInternalSchedules,
  updateSlot,
} from './api'
import { bookingKeys } from './keys'
import type { AdminSlotDetail, InternalSchedule, SlotBatchResult } from './types'
import { useCreateInternalSchedule, useDeleteInternalSchedule, useInternalScheduleList } from './useInternalSchedules'
import { useBatchCreateSlots, useBulkDeleteSlots, useDeleteSlot, usePatchSlot, useSlotBatchPreview, useSlotsCopyPreview } from './useSlots'

/*
 * 行事曆用的 hooks：預覽（dryRun）只在有內容時查詢；建立、刪除、修改後讓 booking 底下的資料一起更新；
 * 刪除後不再保留（也不重新取得）那個時段的詳細資料。
 */

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  batchCreateSlots: vi.fn(),
  bulkDeleteSlots: vi.fn(),
  copySlot: vi.fn(),
  deleteSlot: vi.fn(),
  updateSlot: vi.fn(),
  fetchInternalSchedules: vi.fn(),
  createInternalSchedule: vi.fn(),
  deleteInternalSchedule: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

function setup() {
  const queryClient = createTestQueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  return { queryClient, wrapper, invalidate }
}

const BATCH = { date: '2026-12-18', items: [{ startTime: '09:00', endTime: '10:00' }], capacity: 1, isOpen: true, serviceIds: ['svc-a'], internalNote: null }
const RESULT: SlotBatchResult = { dryRun: true, items: [], okCount: 1, failedCount: 0 }

describe('useSlotBatchPreview', () => {
  it('沒有設定（null）或沒有任何一段時不查詢', () => {
    const { wrapper } = setup()
    renderHook(() => useSlotBatchPreview(null), { wrapper })
    renderHook(() => useSlotBatchPreview({ ...BATCH, items: [] }), { wrapper })
    expect(batchCreateSlots).not.toHaveBeenCalled()
  })

  it('有設定時以 dryRun: true 查詢', async () => {
    vi.mocked(batchCreateSlots).mockResolvedValue(RESULT)
    const { wrapper } = setup()
    const { result } = renderHook(() => useSlotBatchPreview({ ...BATCH, dryRun: false }), { wrapper })
    await waitFor(() => expect(result.current.data).toEqual(RESULT))
    expect(batchCreateSlots).toHaveBeenCalledWith({ ...BATCH, dryRun: true })
  })
})

describe('useBatchCreateSlots', () => {
  it('一律以 dryRun: false 建立；有建立成功才更新 booking 資料', async () => {
    vi.mocked(batchCreateSlots).mockResolvedValue({ ...RESULT, dryRun: false })
    const { wrapper, invalidate } = setup()
    const { result } = renderHook(() => useBatchCreateSlots(), { wrapper })
    await act(() => result.current.mutateAsync({ ...BATCH, dryRun: true }))
    expect(batchCreateSlots).toHaveBeenCalledWith({ ...BATCH, dryRun: false })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: bookingKeys.all })

    invalidate.mockClear()
    vi.mocked(batchCreateSlots).mockResolvedValue({ ...RESULT, dryRun: false, okCount: 0, failedCount: 1 })
    await act(() => result.current.mutateAsync(BATCH))
    expect(invalidate).not.toHaveBeenCalled()
  })
})

describe('useSlotsCopyPreview', () => {
  it('沒有來源或目標時不查詢；都有時以 dryRun 查詢', async () => {
    vi.mocked(copySlot).mockResolvedValue({ dryRun: true, items: [], okCount: 0, failedCount: 0 })
    const { wrapper } = setup()
    renderHook(() => useSlotsCopyPreview([], ['2026-12-20']), { wrapper })
    renderHook(() => useSlotsCopyPreview(['s-1'], []), { wrapper })
    expect(copySlot).not.toHaveBeenCalled()
    const { result } = renderHook(() => useSlotsCopyPreview(['s-1', 's-2'], ['2026-12-20']), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(copySlot).toHaveBeenCalledWith({ sourceSlotIds: ['s-1', 's-2'], targetDates: ['2026-12-20'], dryRun: true })
  })
})

describe('usePatchSlot／useDeleteSlot／useBulkDeleteSlots', () => {
  it('修改：存下最新的時段詳細（下一次修改用新版本），並更新 booking 資料', async () => {
    const saved = { id: 's-1', version: 4, isOpen: false } as AdminSlotDetail
    vi.mocked(updateSlot).mockResolvedValue(saved)
    const { wrapper, queryClient, invalidate } = setup()
    const { result } = renderHook(() => usePatchSlot(), { wrapper })
    await act(() => result.current.mutateAsync({ id: 's-1', payload: { expectedVersion: 3, isOpen: false } }))
    expect(updateSlot).toHaveBeenCalledWith('s-1', { expectedVersion: 3, isOpen: false })
    expect(queryClient.getQueryData(bookingKeys.slot('s-1'))).toBe(saved)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: bookingKeys.all })
  })

  it('刪除：帶版本；移除那個時段的詳細資料（不會再取得已刪除的時段）', async () => {
    vi.mocked(deleteSlot).mockResolvedValue(undefined)
    const { wrapper, queryClient, invalidate } = setup()
    queryClient.setQueryData(bookingKeys.slot('s-1'), { id: 's-1' })
    queryClient.setQueryData(bookingKeys.slot('s-2'), { id: 's-2' })
    const { result } = renderHook(() => useDeleteSlot(), { wrapper })
    await act(() => result.current.mutateAsync({ id: 's-1', expectedVersion: 2 }))
    expect(deleteSlot).toHaveBeenCalledWith('s-1', 2)
    expect(queryClient.getQueryState(bookingKeys.slot('s-1'))).toBeUndefined()
    expect(queryClient.getQueryData(bookingKeys.slot('s-2'))).toEqual({ id: 's-2' })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: bookingKeys.all })
  })

  it('一次刪除多個：只移除真的刪掉的時段', async () => {
    vi.mocked(bulkDeleteSlots).mockResolvedValue({ deletedIds: ['a'], skipped: [{ id: 'b', reason: 'IN_USE', message: '此時段有預約紀錄' }] })
    const { wrapper, queryClient } = setup()
    queryClient.setQueryData(bookingKeys.slot('a'), { id: 'a' })
    queryClient.setQueryData(bookingKeys.slot('b'), { id: 'b' })
    const { result } = renderHook(() => useBulkDeleteSlots(), { wrapper })
    await act(() => result.current.mutateAsync(['a', 'b']))
    expect(bulkDeleteSlots).toHaveBeenCalledWith(['a', 'b'])
    expect(queryClient.getQueryState(bookingKeys.slot('a'))).toBeUndefined()
    expect(queryClient.getQueryData(bookingKeys.slot('b'))).toEqual({ id: 'b' })
  })
})

describe('useInternalSchedules', () => {
  it('列表依日期範圍查詢；key 在 booking 之下（時段變更時一起更新）', async () => {
    vi.mocked(fetchInternalSchedules).mockResolvedValue([])
    const { wrapper, queryClient } = setup()
    const { result } = renderHook(() => useInternalScheduleList({ from: '2026-12-01', to: '2026-12-31' }), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fetchInternalSchedules).toHaveBeenCalledWith({ from: '2026-12-01', to: '2026-12-31' }, expect.anything())
    expect(queryClient.getQueryCache().find({ queryKey: bookingKeys.all, exact: false })).toBeTruthy()
    expect(bookingKeys.scheduleList({ from: 'x' })[0]).toBe('booking')
  })

  it('新增、刪除後更新 booking 資料；刪除移除該行程的詳細資料', async () => {
    vi.mocked(createInternalSchedule).mockResolvedValue({ id: 'n-1' } as InternalSchedule)
    vi.mocked(deleteInternalSchedule).mockResolvedValue(undefined)
    const { wrapper, queryClient, invalidate } = setup()
    const create = renderHook(() => useCreateInternalSchedule(), { wrapper })
    await act(() => create.result.current.mutateAsync({ title: '大掃除', date: '2026-12-24', allDay: true }))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: bookingKeys.all })

    queryClient.setQueryData(bookingKeys.schedule('n-1'), { id: 'n-1' })
    const remove = renderHook(() => useDeleteInternalSchedule(), { wrapper })
    await act(() => remove.result.current.mutateAsync({ id: 'n-1', expectedVersion: 1 }))
    expect(deleteInternalSchedule).toHaveBeenCalledWith('n-1', 1)
    expect(queryClient.getQueryState(bookingKeys.schedule('n-1'))).toBeUndefined()
  })
})
