import type { components } from '@nantiangong/contracts'
import { apiClient } from '../../lib/api/client'
import { ApiError } from '../../lib/api/errors'
import { unwrap } from '../../lib/api/result'

/*
 * 公開預約使用的 API（型別來自 @nantiangong/contracts）：
 * - GET /public/services：已發布服務，只取 booking.enabled 的項目；
 * - GET /slots?serviceId=：公開窗口內的時段與剩餘名額（不含申請人資料）；
 * - POST /appointments：建立申請，Idempotency-Key 標頭防止重複送出。
 * 回應在這裡轉成畫面使用的形狀，API 欄位變動時只需調整本檔。
 */

type Schemas = components['schemas']
type PublicSlot = Schemas['PublicSlotDto']
export type CreateAppointmentBody = Schemas['CreateAppointmentDto']

export interface BookableService {
  serviceId: string
  slug: string
  name: string
  mark: string
  tagline: string
  specialDateOnly: boolean
}

/** available：可預約；full：額滿；closed：宮方暫停受理 */
export type SlotState = 'available' | 'full' | 'closed'

export interface SlotOption {
  id: string
  /** 台北曆日 YYYY-MM-DD */
  date: string
  /** 台北時間 HH:mm */
  start: string
  end: string
  startsAt: string
  endsAt: string
  state: SlotState
  /** 剩餘名額；關閉的時段為 0 */
  remaining: number
}

/** 建立當下的回執：只有編號、狀態與申請項目，不含申請人資料 */
export interface AppointmentReceipt {
  reference: string
  status: Schemas['AppointmentStatus']
  serviceName: string
  /** 台北曆日與時分 */
  date: string
  start: string
  end: string
}

const SLOT_STATE: Record<PublicSlot['status'], SlotState> = {
  AVAILABLE: 'available',
  FULL: 'full',
  CLOSED: 'closed',
}

function toSlotOption(slot: PublicSlot): SlotOption {
  const state = SLOT_STATE[slot.status]
  return {
    id: slot.id,
    date: slot.date,
    start: slot.startTime,
    end: slot.endTime,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    state,
    remaining: state === 'closed' ? 0 : Math.max(0, slot.remaining),
  }
}

/** 已發布服務 → 可線上預約的服務（booking.enabled；實際能否申請還要看時段）；SSR loader 與瀏覽器共用 */
export function toBookableServices(services: Schemas['PublicServiceSummaryDto'][]): BookableService[] {
  return services
    .filter((service) => service.booking.enabled)
    .map((service) => ({
      serviceId: service.booking.serviceId,
      specialDateOnly: service.booking.specialDateOnly,
      slug: service.slug,
      name: service.name,
      mark: service.mark,
      tagline: service.tagline,
    }))
}

export async function fetchBookableServices(signal?: AbortSignal): Promise<BookableService[]> {
  const body = await unwrap(apiClient.GET('/api/v1/public/services', { signal }))
  return toBookableServices(body.data)
}

/** 公開窗口內、接受此服務的時段，依開始時間排序 */
export async function fetchSlots(serviceId: string, signal?: AbortSignal): Promise<SlotOption[]> {
  const body = await unwrap(apiClient.GET('/api/v1/slots', { params: { query: { serviceId } }, signal }))
  return body.data.slots.map(toSlotOption).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
}

/** 送出申請；同一份內容重送時沿用同一把 Idempotency-Key，伺服器回傳同一筆結果 */
export async function createAppointment(payload: CreateAppointmentBody, idempotencyKey: string): Promise<AppointmentReceipt> {
  const body = await unwrap(
    apiClient.POST('/api/v1/appointments', {
      params: { header: { 'Idempotency-Key': idempotencyKey } },
      body: payload,
    }),
  )
  const receipt = body.data
  return {
    reference: receipt.reference,
    status: receipt.status,
    serviceName: receipt.serviceName,
    date: receipt.date,
    start: receipt.startTime,
    end: receipt.endTime,
  }
}

/** 服務已關閉預約、下架或不存在（查時段或送出時）：需回到第一步改選服務 */
export function isServiceUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'SERVICE_UNAVAILABLE' || error.code === 'NOT_FOUND')
}

export const publicBookingKeys = {
  services: ['public', 'booking', 'services'] as const,
  slots: (serviceId: string) => ['public', 'booking', 'slots', serviceId] as const,
}
