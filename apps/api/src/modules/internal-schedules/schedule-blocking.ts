import { AppError } from '../../common/errors/app-error'
import type { DbClient } from '../booking-services/booking-rules'
import { type ScheduleRange, slotBlockedMessage } from './internal-schedule-time'

// 時段與內部行程的衝突查詢：與行程重疊的時間不能建立或移入時段。
// 行程建立在既有時段上是允許的，因此不需要資料庫限制，也不需要鎖定

export interface BlockingSchedule {
  id: string
  title: string
  allDay: boolean
  startsAt: Date
  endsAt: Date
}

const blockingSelect = { id: true, title: true, allDay: true, startsAt: true, endsAt: true } as const

// 與 [startsAt, endsAt) 重疊的內部行程（前後相接不算），依開始時間排序
export function findBlockingSchedules(client: DbClient, range: ScheduleRange): Promise<BlockingSchedule[]> {
  return client.internalSchedule.findMany({
    where: { startsAt: { lt: range.endsAt }, endsAt: { gt: range.startsAt } },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: blockingSelect,
  })
}

export function slotBlockedError(schedules: ReadonlyArray<BlockingSchedule>): AppError {
  const message = slotBlockedMessage(schedules)
  return new AppError('SLOT_BLOCKED', { message, fieldErrors: { startTime: [message] } })
}

export async function assertNotBlocked(client: DbClient, range: ScheduleRange): Promise<void> {
  const schedules = await findBlockingSchedules(client, range)
  if (schedules.length > 0) throw slotBlockedError(schedules)
}
