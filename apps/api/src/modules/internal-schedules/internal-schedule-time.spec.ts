import { describe, expect, it } from 'vitest'
import {
  buildScheduleRange,
  formatScheduleLabel,
  rangesOverlap,
  scheduleConflictMessage,
  slotBlockedMessage,
  toScheduleClock,
} from './internal-schedule-time'

describe('internal-schedule-time', () => {
  it('整天為台北當日 00:00 到次日 00:00，忽略起訖時間', () => {
    const result = buildScheduleRange('2026-12-20', true, '09:00', undefined)
    expect(result).toEqual({
      ok: true,
      range: { startsAt: new Date('2026-12-19T16:00:00.000Z'), endsAt: new Date('2026-12-20T16:00:00.000Z') },
    })
  })

  it('指定時間：起訖必填、結束需晚於開始', () => {
    expect(buildScheduleRange('2026-12-20', false, undefined, undefined)).toEqual({
      ok: false,
      fieldErrors: { startTime: ['請選擇開始時間'], endTime: ['請選擇結束時間'] },
    })
    expect(buildScheduleRange('2026-12-20', false, '09:00', undefined)).toEqual({
      ok: false,
      fieldErrors: { endTime: ['請選擇結束時間'] },
    })
    // 選填欄位送 null 會通過 @IsOptional：與未送出相同，回欄位錯誤而不是 500
    expect(buildScheduleRange('2026-12-20', false, null, '10:00')).toEqual({
      ok: false,
      fieldErrors: { startTime: ['請選擇開始時間'] },
    })
    expect(buildScheduleRange('2026-12-20', false, '10:00', '10:00')).toEqual({
      ok: false,
      fieldErrors: { endTime: ['結束時間必須晚於開始時間'] },
    })
    const ok = buildScheduleRange('2026-12-20', false, '09:00', '12:30')
    expect(ok).toEqual({
      ok: true,
      range: { startsAt: new Date('2026-12-20T01:00:00.000Z'), endsAt: new Date('2026-12-20T04:30:00.000Z') },
    })
  })

  it('換回台北日期與時間；整天時時間為 null', () => {
    const allDay = { allDay: true, startsAt: new Date('2026-12-19T16:00:00Z'), endsAt: new Date('2026-12-20T16:00:00Z') }
    expect(toScheduleClock(allDay)).toEqual({ date: '2026-12-20', startTime: null, endTime: null })
    const timed = { allDay: false, startsAt: new Date('2026-12-19T16:30:00Z'), endsAt: new Date('2026-12-19T18:00:00Z') }
    expect(toScheduleClock(timed)).toEqual({ date: '2026-12-20', startTime: '00:30', endTime: '02:00' })
  })

  it('顯示文字與訊息', () => {
    const timed = { title: '法會準備', allDay: false, startsAt: new Date('2026-12-20T01:00:00Z'), endsAt: new Date('2026-12-20T04:00:00Z') }
    const allDay = { title: '大掃除', allDay: true, startsAt: new Date('2026-12-19T16:00:00Z'), endsAt: new Date('2026-12-20T16:00:00Z') }
    expect(formatScheduleLabel(timed)).toBe('法會準備 09:00–12:00')
    expect(formatScheduleLabel(allDay)).toBe('大掃除 整天')
    expect(slotBlockedMessage([allDay, timed])).toBe('這段時間有內部行程：大掃除 整天、法會準備 09:00–12:00')
    expect(scheduleConflictMessage([timed])).toBe('與內部行程重疊：法會準備 09:00–12:00')
  })

  it('重疊判斷：前後相接不算重疊', () => {
    const a = { startsAt: new Date('2026-12-20T01:00:00Z'), endsAt: new Date('2026-12-20T02:00:00Z') }
    const touching = { startsAt: new Date('2026-12-20T02:00:00Z'), endsAt: new Date('2026-12-20T03:00:00Z') }
    const inside = { startsAt: new Date('2026-12-20T01:30:00Z'), endsAt: new Date('2026-12-20T01:45:00Z') }
    expect(rangesOverlap(a, touching)).toBe(false)
    expect(rangesOverlap(touching, a)).toBe(false)
    expect(rangesOverlap(a, inside)).toBe(true)
    expect(rangesOverlap(inside, a)).toBe(true)
  })
})
