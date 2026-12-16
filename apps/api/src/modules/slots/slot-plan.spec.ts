import { describe, expect, it } from 'vitest'
import { taipeiInstant } from './slot-time'
import { judgePlannedRange, type PlanContext } from './slot-plan'

const DATE = '2026-12-20'

function range(start: string, end: string) {
  return { startsAt: taipeiInstant(DATE, start), endsAt: taipeiInstant(DATE, end) }
}

function context(overrides: Partial<PlanContext> = {}): PlanContext {
  return {
    now: new Date('2026-12-01T00:00:00Z'),
    existing: [],
    schedules: [],
    accepted: [],
    siblingMessage: '與本次建立的其他時段重疊',
    ...overrides,
  }
}

const schedule = { id: 'sch-1', title: '法會準備', allDay: false, ...range('10:00', '12:00') }
const allDaySchedule = {
  id: 'sch-2',
  title: '大掃除',
  allDay: true,
  startsAt: taipeiInstant(DATE, '00:00'),
  endsAt: taipeiInstant('2026-12-21', '00:00'),
}

describe('judgePlannedRange', () => {
  it('沒有衝突時可以建立', () => {
    expect(judgePlannedRange(range('09:00', '10:00'), context({ schedules: [schedule] }))).toEqual({
      status: 'OK',
      conflictScheduleIds: [],
    })
  })

  it('已開始的時間為 INVALID（優先於其他判斷）', () => {
    const verdict = judgePlannedRange(range('09:00', '10:00'), context({ now: taipeiInstant(DATE, '09:00'), schedules: [schedule] }))
    expect(verdict).toEqual({ status: 'INVALID', message: '時間已過，不能建立', conflictSlotIds: [], conflictScheduleIds: [] })
  })

  it('與既有時段重疊優先回報，同時附上重疊的內部行程', () => {
    const existing = [{ id: 'slot-1', ...range('10:30', '11:30') }]
    const verdict = judgePlannedRange(range('10:00', '11:00'), context({ existing, schedules: [schedule] }))
    expect(verdict).toEqual({
      status: 'CONFLICT',
      message: '與既有時段重疊：2026-12-20 10:30–11:30',
      conflictSlotIds: ['slot-1'],
      conflictScheduleIds: ['sch-1'],
    })
  })

  it('與內部行程重疊為 CONFLICT；整天行程擋住整天', () => {
    expect(judgePlannedRange(range('11:00', '13:00'), context({ schedules: [schedule] }))).toEqual({
      status: 'CONFLICT',
      message: '與內部行程重疊：法會準備 10:00–12:00',
      conflictSlotIds: [],
      conflictScheduleIds: ['sch-1'],
    })
    expect(judgePlannedRange(range('23:00', '23:30'), context({ schedules: [allDaySchedule] }))).toMatchObject({
      status: 'CONFLICT',
      message: '與內部行程重疊：大掃除 整天',
      conflictScheduleIds: ['sch-2'],
    })
  })

  it('與本次較早接受的項目重疊：執行時附上已建立的編號，預覽時沒有', () => {
    const preview = judgePlannedRange(range('09:30', '10:30'), context({ accepted: [{ id: null, ...range('09:00', '10:00') }] }))
    expect(preview).toEqual({ status: 'CONFLICT', message: '與本次建立的其他時段重疊', conflictSlotIds: [], conflictScheduleIds: [] })
    const executed = judgePlannedRange(range('09:30', '10:30'), context({ accepted: [{ id: 'new-1', ...range('09:00', '10:00') }] }))
    expect(executed).toMatchObject({ status: 'CONFLICT', conflictSlotIds: ['new-1'] })
  })

  it('前後相接不算重疊', () => {
    const existing = [{ id: 'slot-1', ...range('08:00', '09:00') }]
    const accepted = [{ id: null, ...range('10:00', '11:00') }]
    expect(judgePlannedRange(range('09:00', '10:00'), context({ existing, accepted, schedules: [schedule] })).status).toBe('OK')
  })
})
