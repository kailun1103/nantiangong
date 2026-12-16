import supertest, { type Test } from 'supertest'
import type TestAgent from 'supertest/lib/agent'
import { addDays, taipeiStartOfDay, type DateString } from '../../src/common/time/taipei-time'
import type { PrismaService } from '../../src/database/prisma.service'
import { CSRF_HEADER } from '../../src/modules/auth/auth.constants'
import { taipeiInstant } from '../../src/modules/slots/slot-time'
import { getCsrf, readPath, type TestApp } from '../helpers'
import { keysOf } from './fixtures'

// 時段行事曆（內部行程、刪除時段、快速排一天）整合測試共用的 fixture

export const SCHEDULES_PATH = '/api/v1/admin/internal-schedules'
export const SLOTS_PATH = '/api/v1/admin/slots'
// 格式正確但不存在的 uuid
export const MISSING_ID = '00000000-0000-4000-8000-000000000000'

export interface ScheduleFixtureOptions {
  date: DateString
  title?: string
  note?: string | null
  // 省略起訖時間時建立整天的行程
  startTime?: string
  endTime?: string
  createdById?: string | null
}

// 直接以 Prisma 建立內部行程（不經 API），整天 = 台北當日 00:00 到次日 00:00
export async function createSchedule(prisma: PrismaService, options: ScheduleFixtureOptions): Promise<string> {
  const range = scheduleRange(options.date, options.startTime, options.endTime)
  const schedule = await prisma.internalSchedule.create({
    data: {
      title: options.title ?? '內部行程',
      note: options.note ?? null,
      allDay: options.startTime === undefined,
      startsAt: range.startsAt,
      endsAt: range.endsAt,
      createdById: options.createdById ?? null,
    },
  })
  return schedule.id
}

// 行程的起訖 instant；沒有時間時為整天
export function scheduleRange(date: DateString, startTime?: string, endTime?: string): { startsAt: Date; endsAt: Date } {
  if (startTime === undefined || endTime === undefined) {
    return { startsAt: taipeiStartOfDay(date), endsAt: taipeiStartOfDay(addDays(date, 1)) }
  }
  return { startsAt: taipeiInstant(date, startTime), endsAt: taipeiInstant(date, endTime) }
}

// 台北日期＋時間的 ISO 字串（斷言 startsAt／endsAt 用）
export function isoAt(date: DateString, time: string): string {
  return taipeiInstant(date, time).toISOString()
}

// 錯誤回應 fieldErrors 的鍵（排序後）
export function fieldErrorKeys(body: unknown): string[] {
  return keysOf(readPath(body, 'error', 'fieldErrors'))
}

// 回應 data 陣列中每一項的某個欄位
export function pluck(body: unknown, key: string, ...path: string[]): unknown[] {
  const list = readPath(body, 'data', ...path)
  if (!Array.isArray(list)) throw new Error(`預期 data${path.length > 0 ? `.${path.join('.')}` : ''} 為陣列，實際為：${JSON.stringify(list)}`)
  return list.map((item: unknown) => readPath(item, key))
}

// 未登入的匿名 agent：已取得 CSRF token 並帶同源 Origin，用來確認後台端點回 401（而不是被 CSRF 擋下）
export async function anonymousAgent(testApp: TestApp): Promise<TestAgent> {
  const { agent, csrfToken } = await getCsrf(testApp, supertest.agent(testApp.app.getHttpServer()))
  agent.set('Origin', testApp.config.http.appOrigin).set(CSRF_HEADER, csrfToken)
  return agent
}

export type MutatingMethod = 'post' | 'patch' | 'delete'

export interface EndpointCall {
  method: 'get' | MutatingMethod
  path: string
  query?: Record<string, string | number>
  body?: object
}

export interface SendOptions {
  // 覆寫標頭（例如錯誤的 CSRF token 或跨站 Origin）
  headers?: Record<string, string>
  // 移除 agent 預設帶的標頭（例如 CSRF token）
  unset?: string
}

// 依 method 送出請求
export function sendCall(agent: TestAgent, call: EndpointCall, options: SendOptions = {}): Test {
  const query = call.query ?? {}
  const pending = start(agent, call).query(query).set(options.headers ?? {})
  const request = options.unset === undefined ? pending : pending.unset(options.unset)
  return call.method === 'get' ? request : request.send(call.body ?? {})
}

function start(agent: TestAgent, call: EndpointCall): Test {
  switch (call.method) {
    case 'get':
      return agent.get(call.path)
    case 'post':
      return agent.post(call.path)
    case 'patch':
      return agent.patch(call.path)
    case 'delete':
      return agent.delete(call.path)
  }
}
