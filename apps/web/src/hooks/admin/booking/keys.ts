/*
 * booking 領域的 Query key；第一段固定為 'booking'，與其他領域區隔。
 * 變更預約或時段後，以 bookingKeys.all 前綴一次讓總覽、列表、詳細與時段一起更新（名額彼此相關）。
 */

type QueryParams = Record<string, string | number>

export const bookingKeys = {
  all: ['booking'] as const,
  dashboard: ['booking', 'dashboard'] as const,
  appointments: ['booking', 'appointments'] as const,
  appointmentList: (query: QueryParams) => ['booking', 'appointments', 'list', query] as const,
  appointment: (id: string) => ['booking', 'appointments', 'detail', id] as const,
  appointmentLogs: (id: string) => ['booking', 'appointments', 'logs', id] as const,
  slots: ['booking', 'slots'] as const,
  slotList: (query: QueryParams) => ['booking', 'slots', 'list', query] as const,
  slot: (id: string) => ['booking', 'slots', 'detail', id] as const,
  schedules: ['booking', 'internal-schedules'] as const,
  scheduleList: (query: QueryParams) => ['booking', 'internal-schedules', 'list', query] as const,
  schedule: (id: string) => ['booking', 'internal-schedules', 'detail', id] as const,
  services: ['booking', 'services'] as const,
  serviceList: ['booking', 'services', 'list'] as const,
  service: (id: string) => ['booking', 'services', 'detail', id] as const,
}
