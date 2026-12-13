// @vitest-environment happy-dom
import type { paths } from '@nantiangong/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bookingKeys } from './keys'
import { useChangeAppointmentStatus } from './useAppointments'
import { useCopySlot } from './useSlots'

/*
 * 預約變更成功後的快取更新：
 * - 這一筆的詳細資料直接用伺服器回應更新（不再重抓、也不先顯示完成再回滾）；
 * - 總覽、列表、時段名額等其他預約資料標記為過期，下次顯示時重新取得；
 * - 失敗時不動任何快取。
 */

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())

vi.mock('../../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return { apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }) }
})

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  cleanup()
  fetchMock.mockReset()
})

const KEYS = {
  dashboard: bookingKeys.dashboard,
  list: bookingKeys.appointmentList({ status: 'PENDING' }),
  detail: bookingKeys.appointment('a-1'),
  logs: bookingKeys.appointmentLogs('a-1'),
  otherDetail: bookingKeys.appointment('a-2'),
  slots: bookingKeys.slotList({ from: '2026-12-01', to: '2026-12-31' }),
}

function setup<T>(useHook: () => T) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  for (const key of Object.values(KEYS)) queryClient.setQueryData(key, { cached: true })
  queryClient.setQueryData(['public', 'booking', 'slots', 'svc-1'], [])
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children)
  const hook = renderHook(useHook, { wrapper })
  const invalidated = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated
  return { hook, queryClient, invalidated }
}

describe('useChangeAppointmentStatus', () => {
  it('成功：以回應更新這一筆，其他預約資料（總覽、列表、時段名額、紀錄）標記為過期', async () => {
    const updated = { id: 'a-1', status: 'CONFIRMED', version: 4 }
    fetchMock.mockResolvedValue(json(200, { data: updated }))
    const { hook, queryClient, invalidated } = setup(() => useChangeAppointmentStatus('a-1'))

    await act(async () => {
      await hook.result.current.mutateAsync({ expectedVersion: 3, status: 'CONFIRMED' })
    })

    expect(queryClient.getQueryData(KEYS.detail)).toEqual(updated)
    expect(invalidated(KEYS.detail)).toBe(false)
    for (const key of [KEYS.dashboard, KEYS.list, KEYS.logs, KEYS.otherDetail, KEYS.slots]) expect(invalidated(key)).toBe(true)
    // 公開預約頁的快取不在後台範圍
    expect(invalidated(['public', 'booking', 'slots', 'svc-1'])).toBe(false)
  })

  it('失敗（例如狀態已被別人改變）：不更新、不標記任何快取', async () => {
    fetchMock.mockResolvedValue(json(409, { error: { code: 'INVALID_TRANSITION', message: '狀態已改變' } }))
    const { hook, queryClient, invalidated } = setup(() => useChangeAppointmentStatus('a-1'))

    await act(async () => {
      await hook.result.current.mutateAsync({ expectedVersion: 3, status: 'CONFIRMED' }).catch(() => undefined)
    })

    expect(queryClient.getQueryData(KEYS.detail)).toEqual({ cached: true })
    for (const key of Object.values(KEYS)) expect(invalidated(key)).toBe(false)
  })
})

describe('useCopySlot', () => {
  it('實際複製且有成功筆數時才讓時段與名額重新取得；只預覽或全部失敗時不動', async () => {
    const result = (dryRun: boolean, okCount: number) => ({ dryRun, okCount, failedCount: 0, items: [] })
    fetchMock.mockImplementation(async (request) => {
      const body = JSON.parse(await request.text()) as { dryRun: boolean; targetDates: string[] }
      return json(200, { data: result(body.dryRun, body.targetDates.length) })
    })
    const { hook, invalidated } = setup(() => useCopySlot())

    await act(async () => {
      await hook.result.current.mutateAsync({ sourceSlotIds: ['s-1'], targetDates: ['2026-12-20'], dryRun: true })
    })
    expect(invalidated(KEYS.slots)).toBe(false)

    await act(async () => {
      await hook.result.current.mutateAsync({ sourceSlotIds: ['s-1'], targetDates: [], dryRun: false })
    })
    expect(invalidated(KEYS.slots)).toBe(false)

    await act(async () => {
      await hook.result.current.mutateAsync({ sourceSlotIds: ['s-1'], targetDates: ['2026-12-20'], dryRun: false })
    })
    expect(invalidated(KEYS.slots)).toBe(true)
    expect(invalidated(KEYS.dashboard)).toBe(true)
  })
})
