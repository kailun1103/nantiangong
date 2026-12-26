import type { AppointmentDetail } from '../hooks/admin/booking/types'

/** 後台預約詳細的測試資料（只供測試使用）：待確認、單一時段 */
export function testAppointment(extra: Partial<AppointmentDetail> = {}): AppointmentDetail {
  const slot = {
    id: '00000000-0000-4000-8000-0000000000a1',
    date: '2026-12-20',
    startTime: '10:00',
    endTime: '11:00',
    startsAt: '2026-12-20T02:00:00.000Z',
    endsAt: '2026-12-20T03:00:00.000Z',
  }
  return {
    id: '00000000-0000-4000-8000-0000000000b1',
    reference: 'NTG-0001',
    participantName: '王小明',
    phone: '0912345678',
    status: 'PENDING',
    service: { id: '00000000-0000-4000-8000-0000000000c1', code: 'BUYUN', name: '補運祭改' },
    slot,
    endSlot: slot,
    slotCount: 1,
    serviceNameSnapshot: '補運祭改',
    waitingOverdue: false,
    erasedAt: null,
    version: 3,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    lineId: null,
    note: null,
    internalNote: null,
    snapshot: {
      serviceCode: 'BUYUN',
      serviceName: '補運祭改',
      date: slot.date,
      startTime: slot.startTime,
      endTime: slot.endTime,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
    },
    allowedStatuses: ['CONFIRMED', 'CANCELLED', 'REJECTED'],
    canReschedule: true,
    ...extra,
  }
}
