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
/** POST /appointments 的內容；slotCount 選填（API 預設 1），單一時段的申請不送 */
export type CreateAppointmentBody = Schemas['CreateAppointmentDto']

export interface BookableService {
  serviceId: string
  slug: string
  name: string
  mark: string
  tagline: string
  specialDateOnly: boolean
  /** 可從一個時段起連續預約多個時段（例如命盤論事）；false 時每筆只能預約一個時段 */
  allowMultiSlot: boolean
}

/** available：可預約；full：名額已被預約完（畫面顯示「已預約」）；closed：宮方暫停受理 */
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
  /** 台北曆日與時分；start 為第一個時段的開始，end 為最後一個時段的結束（連續多個時段時為整段的結束） */
  date: string
  start: string
  end: string
  startsAt: string
  endsAt: string
  /** 這筆申請占用的連續時段數（送出時的 slotCount，未送即 1） */
  slotCount: number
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
      allowMultiSlot: service.booking.allowMultiSlot,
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
    startsAt: receipt.startsAt,
    endsAt: receipt.endsAt,
    slotCount: payload.slotCount ?? 1,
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
