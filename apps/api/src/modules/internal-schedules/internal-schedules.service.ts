import { Injectable } from '@nestjs/common'
import type { InternalSchedule } from '../../generated/prisma/client'
import { AppError } from '../../common/errors/app-error'
import { addDays, diffDays, taipeiStartOfDay } from '../../common/time/taipei-time'
import { isCheckViolation } from '../../database/database-errors'
import { lockRowForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransaction } from '../../database/transactions'
import { AuditService } from '../audit/audit.service'
import type {
  CreateInternalScheduleDto,
  DeleteInternalScheduleQueryDto,
  InternalScheduleDto,
  InternalScheduleListQueryDto,
  UpdateInternalScheduleDto,
} from './dto/internal-schedule.dto'
import { buildScheduleRange, SCHEDULE_END_AFTER_START, type ScheduleRange, toScheduleClock } from './internal-schedule-time'

export const INTERNAL_SCHEDULE_AUDIT_RESOURCE = 'internal_schedule'
const LIST_MAX_DAYS = 93
const LIST_MAX_ROWS = 2000
const NOT_FOUND_MESSAGE = '找不到此內部行程'

type Changes = Record<string, { from: unknown; to: unknown }>

@Injectable()
export class InternalSchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // 與日期區間 [from, to]（台北日期，含）有交集的行程
  async list(query: InternalScheduleListQueryDto): Promise<InternalScheduleDto[]> {
    if (query.from > query.to) throw AppError.validation({ to: ['結束日期不可早於開始日期'] })
    if (diffDays(query.from, query.to) >= LIST_MAX_DAYS) {
      throw AppError.validation({ to: [`日期區間最長 ${LIST_MAX_DAYS} 天`] })
    }
    const schedules = await this.prisma.internalSchedule.findMany({
      where: {
        startsAt: { lt: taipeiStartOfDay(addDays(query.to, 1)) },
        endsAt: { gt: taipeiStartOfDay(query.from) },
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: LIST_MAX_ROWS,
    })
    return schedules.map(toInternalScheduleDto)
  }

  async get(id: string): Promise<InternalScheduleDto> {
    const schedule = await this.prisma.internalSchedule.findUnique({ where: { id } })
    if (schedule === null) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
    return toInternalScheduleDto(schedule)
  }

  async create(dto: CreateInternalScheduleDto, actorId: string, requestId: string | undefined): Promise<InternalScheduleDto> {
    const range = requireRange(dto.date, dto.allDay, dto.startTime, dto.endTime)
    try {
      const schedule = await runInTransaction(this.prisma, async (tx) => {
        const created = await tx.internalSchedule.create({
          data: {
            title: dto.title,
            note: dto.note ?? null,
            allDay: dto.allDay,
            startsAt: range.startsAt,
            endsAt: range.endsAt,
            createdById: actorId,
          },
        })
        await this.audit.record(
          {
            actorId,
            resourceType: INTERNAL_SCHEDULE_AUDIT_RESOURCE,
            resourceId: created.id,
            action: 'internal_schedule.created',
            changes: snapshotChanges(created, 'created'),
            requestId: requestId ?? null,
          },
          tx,
        )
        return created
      })
      return toInternalScheduleDto(schedule)
    } catch (error) {
      throw translateError(error)
    }
  }

  async update(
    id: string,
    dto: UpdateInternalScheduleDto,
    actorId: string,
    requestId: string | undefined,
  ): Promise<InternalScheduleDto> {
    try {
      const schedule = await runInTransaction(this.prisma, async (tx) => {
        if (!(await lockRowForUpdate(tx, 'internal_schedules', id))) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
        const current = await tx.internalSchedule.findUniqueOrThrow({ where: { id } })
        if (current.version !== dto.expectedVersion) throw new AppError('EDIT_CONFLICT')

        const next = planUpdate(current, dto)
        const changes = diffSchedule(current, next)
        if (Object.keys(changes).length === 0) return current

        const updated = await tx.internalSchedule.update({
          where: { id },
          data: { ...next, version: { increment: 1 } },
        })
        await this.audit.record(
          {
            actorId,
            resourceType: INTERNAL_SCHEDULE_AUDIT_RESOURCE,
            resourceId: id,
            action: 'internal_schedule.updated',
            changes,
            requestId: requestId ?? null,
          },
          tx,
        )
        return updated
      })
      return toInternalScheduleDto(schedule)
    } catch (error) {
      throw translateError(error)
    }
  }

  async remove(id: string, query: DeleteInternalScheduleQueryDto, actorId: string, requestId: string | undefined): Promise<void> {
    await runInTransaction(this.prisma, async (tx) => {
      if (!(await lockRowForUpdate(tx, 'internal_schedules', id))) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      const current = await tx.internalSchedule.findUniqueOrThrow({ where: { id } })
      if (current.version !== query.expectedVersion) throw new AppError('EDIT_CONFLICT')
      await tx.internalSchedule.delete({ where: { id } })
      await this.audit.record(
        {
          actorId,
          resourceType: INTERNAL_SCHEDULE_AUDIT_RESOURCE,
          resourceId: id,
          action: 'internal_schedule.deleted',
          changes: snapshotChanges(current, 'deleted'),
          requestId: requestId ?? null,
        },
        tx,
      )
    })
  }
}

// ---- 純函式（供單元測試） ----

export interface ScheduleFields {
  title: string
  note: string | null
  allDay: boolean
  startsAt: Date
  endsAt: Date
}

export function toInternalScheduleDto(schedule: InternalSchedule): InternalScheduleDto {
  return {
    id: schedule.id,
    title: schedule.title,
    note: schedule.note,
    allDay: schedule.allDay,
    ...toScheduleClock(schedule),
    startsAt: schedule.startsAt.toISOString(),
    endsAt: schedule.endsAt.toISOString(),
    version: schedule.version,
    createdAt: schedule.createdAt.toISOString(),
    updatedAt: schedule.updatedAt.toISOString(),
  }
}

// 修改後的完整欄位。日期、整天與時間沒有送出的部分沿用目前值；
// 改為指定時間時需要起訖時間（本次送出，或原本就是指定時間時沿用）
export function planUpdate(current: ScheduleFields, dto: UpdateInternalScheduleDto): ScheduleFields {
  const clock = toScheduleClock(current)
  const allDay = dto.allDay ?? current.allDay
  const timingTouched = dto.date !== undefined || dto.allDay !== undefined || dto.startTime !== undefined || dto.endTime !== undefined
  let range: ScheduleRange = { startsAt: current.startsAt, endsAt: current.endsAt }
  if (timingTouched) {
    range = requireRange(
      dto.date ?? clock.date,
      allDay,
      dto.startTime ?? clock.startTime ?? undefined,
      dto.endTime ?? clock.endTime ?? undefined,
    )
  }
  return {
    title: dto.title ?? current.title,
    note: dto.note === undefined ? current.note : dto.note,
    allDay,
    startsAt: range.startsAt,
    endsAt: range.endsAt,
  }
}

export function diffSchedule(current: ScheduleFields, next: ScheduleFields): Changes {
  const changes: Changes = {}
  if (next.title !== current.title) changes.title = { from: current.title, to: next.title }
  if (next.note !== current.note) changes.note = { from: current.note, to: next.note }
  if (next.allDay !== current.allDay) changes.allDay = { from: current.allDay, to: next.allDay }
  if (next.startsAt.getTime() !== current.startsAt.getTime()) {
    changes.startsAt = { from: current.startsAt.toISOString(), to: next.startsAt.toISOString() }
  }
  if (next.endsAt.getTime() !== current.endsAt.getTime()) {
    changes.endsAt = { from: current.endsAt.toISOString(), to: next.endsAt.toISOString() }
  }
  return changes
}

function snapshotChanges(schedule: ScheduleFields, kind: 'created' | 'deleted'): Changes {
  const values: Record<string, unknown> = {
    title: schedule.title,
    note: schedule.note,
    allDay: schedule.allDay,
    startsAt: schedule.startsAt.toISOString(),
    endsAt: schedule.endsAt.toISOString(),
  }
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, kind === 'created' ? { from: null, to: value } : { from: value, to: null }]),
  )
}

function requireRange(
  date: string,
  allDay: boolean,
  startTime: string | null | undefined,
  endTime: string | null | undefined,
): ScheduleRange {
  const result = buildScheduleRange(date, allDay, startTime, endTime)
  if (!result.ok) throw AppError.validation(result.fieldErrors)
  return result.range
}

function translateError(error: unknown): unknown {
  if (isCheckViolation(error)) return AppError.validation({ endTime: [SCHEDULE_END_AFTER_START] })
  return error
}
