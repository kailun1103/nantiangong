import { describe, expect, it } from 'vitest'
import { AppError } from '../../common/errors/app-error'
import type { UpdateInternalScheduleDto } from './dto/internal-schedule.dto'
import { diffSchedule, planUpdate, type ScheduleFields, toInternalScheduleDto } from './internal-schedules.service'

const timed: ScheduleFields = {
  title: '法會準備',
  note: null,
  allDay: false,
  // 台北 2026-12-20 09:00–12:00
  startsAt: new Date('2026-12-20T01:00:00.000Z'),
  endsAt: new Date('2026-12-20T04:00:00.000Z'),
}

const allDay: ScheduleFields = {
  title: '大掃除',
  note: '全體',
  allDay: true,
  startsAt: new Date('2026-12-19T16:00:00.000Z'),
  endsAt: new Date('2026-12-20T16:00:00.000Z'),
}

function update(patch: Omit<UpdateInternalScheduleDto, 'expectedVersion'>): UpdateInternalScheduleDto {
  return { expectedVersion: 1, ...patch }
}

function validationErrors(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(AppError)
    return (error as AppError).fieldErrors
  }
  throw new Error('預期驗證錯誤')
}

describe('planUpdate', () => {
  it('只改名稱或備註時保留時間', () => {
    const next = planUpdate(timed, update({ title: '布置', note: null }))
    expect(next).toEqual({ ...timed, title: '布置' })
    expect(diffSchedule(timed, next)).toEqual({ title: { from: '法會準備', to: '布置' } })
  })

  it('改日期沿用原本的起訖時間', () => {
    const next = planUpdate(timed, update({ date: '2026-12-22' }))
    expect(next.startsAt.toISOString()).toBe('2026-12-22T01:00:00.000Z')
    expect(next.endsAt.toISOString()).toBe('2026-12-22T04:00:00.000Z')
  })

  it('只改結束時間時沿用開始時間；結束早於開始被拒絕', () => {
    expect(planUpdate(timed, update({ endTime: '10:00' })).endsAt.toISOString()).toBe('2026-12-20T02:00:00.000Z')
    expect(validationErrors(() => planUpdate(timed, update({ endTime: '08:00' })))).toEqual({
      endTime: ['結束時間必須晚於開始時間'],
    })
  })

  it('改為整天：當日 00:00 到次日 00:00', () => {
    const next = planUpdate(timed, update({ allDay: true }))
    expect(next).toMatchObject({
      allDay: true,
      startsAt: new Date('2026-12-19T16:00:00.000Z'),
      endsAt: new Date('2026-12-20T16:00:00.000Z'),
    })
    expect(Object.keys(diffSchedule(timed, next)).sort()).toEqual(['allDay', 'endsAt', 'startsAt'])
  })

  it('整天改為指定時間需要兩個時間', () => {
    expect(validationErrors(() => planUpdate(allDay, update({ allDay: false })))).toEqual({
      startTime: ['請選擇開始時間'],
      endTime: ['請選擇結束時間'],
    })
    expect(validationErrors(() => planUpdate(allDay, update({ allDay: false, startTime: '09:00' })))).toEqual({
      endTime: ['請選擇結束時間'],
    })
    const next = planUpdate(allDay, update({ allDay: false, startTime: '09:00', endTime: '10:00' }))
    expect(next).toMatchObject({ allDay: false, startsAt: new Date('2026-12-20T01:00:00.000Z') })
  })

  it('整天行程只送時間時仍是整天（時間被忽略）', () => {
    const next = planUpdate(allDay, update({ startTime: '09:00', endTime: '10:00' }))
    expect(diffSchedule(allDay, next)).toEqual({})
  })

  it('清除備註', () => {
    expect(diffSchedule(allDay, planUpdate(allDay, update({ note: null })))).toEqual({ note: { from: '全體', to: null } })
  })
})

describe('toInternalScheduleDto', () => {
  it('整天的行程時間為 null；日期為台北日期', () => {
    const createdAt = new Date('2026-12-01T00:00:00.000Z')
    const dto = toInternalScheduleDto({ id: 'id-1', version: 2, createdById: null, createdAt, updatedAt: createdAt, ...allDay })
    expect(dto).toEqual({
      id: 'id-1',
      title: '大掃除',
      note: '全體',
      allDay: true,
      date: '2026-12-20',
      startTime: null,
      endTime: null,
      startsAt: '2026-12-19T16:00:00.000Z',
      endsAt: '2026-12-20T16:00:00.000Z',
      version: 2,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    })
  })
})
