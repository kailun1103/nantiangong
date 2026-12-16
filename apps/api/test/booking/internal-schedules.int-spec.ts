import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addDays, taipeiStartOfDay } from '../../src/common/time/taipei-time'
import { CSRF_HEADER } from '../../src/modules/auth/auth.constants'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import {
  anonymousAgent,
  createSchedule,
  type EndpointCall,
  fieldErrorKeys,
  isoAt,
  MISSING_ID,
  pluck,
  SCHEDULES_PATH,
  sendCall,
} from './calendar-fixtures'
import { futureDate, keysOf } from './fixtures'

// 內部行程（後台行事曆用）：列表／單筆／新增／修改／刪除、版本檢查、稽核、登入與 CSRF

const SCHEDULE_DTO_KEYS = [
  'allDay',
  'createdAt',
  'date',
  'endTime',
  'endsAt',
  'id',
  'note',
  'startTime',
  'startsAt',
  'title',
  'updatedAt',
  'version',
].sort()

describe('內部行程', () => {
  let t: TestApp
  let admin: TestAgent
  let adminId: string

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    const user = await createAdminUser(t.prisma)
    adminId = user.id
    admin = (await loginAs(t, user)).agent
  })

  function create(body: Record<string, unknown>) {
    return admin.post(SCHEDULES_PATH).send(body)
  }

  function patch(id: string, body: Record<string, unknown>) {
    return admin.patch(`${SCHEDULES_PATH}/${id}`).send(body)
  }

  function remove(id: string, expectedVersion?: number) {
    const query = expectedVersion === undefined ? {} : { expectedVersion }
    return admin.delete(`${SCHEDULES_PATH}/${id}`).query(query)
  }

  async function auditActions(id: string): Promise<string[]> {
    const audits = await t.prisma.auditLog.findMany({
      where: { resourceType: 'internal_schedule', resourceId: id },
      orderBy: { createdAt: 'asc' },
    })
    return audits.map((audit) => audit.action)
  }

  describe('新增', () => {
    it('計時行程：標題與備註去除前後空白，回傳台北日期與時間，記錄建立者並寫入稽核', async () => {
      const date = futureDate(4)
      const response = await create({ title: '  法會準備 ', note: '  搬桌椅  ', date, allDay: false, startTime: '10:00', endTime: '12:00' })
      expect(response.status).toBe(201)
      const data = readPath(response.body, 'data')
      expect(keysOf(data)).toEqual(SCHEDULE_DTO_KEYS)
      expect(data).toMatchObject({
        title: '法會準備',
        note: '搬桌椅',
        allDay: false,
        date,
        startTime: '10:00',
        endTime: '12:00',
        startsAt: isoAt(date, '10:00'),
        endsAt: isoAt(date, '12:00'),
        version: 1,
      })
      expect(readPath(data, 'createdAt')).toEqual(expect.any(String))
      expect(readPath(data, 'updatedAt')).toEqual(expect.any(String))

      const id = readString(response.body, 'data', 'id')
      const row = await t.prisma.internalSchedule.findUniqueOrThrow({ where: { id } })
      expect(row).toMatchObject({ title: '法會準備', note: '搬桌椅', allDay: false, version: 1, createdById: adminId })
      expect(row.startsAt.toISOString()).toBe(isoAt(date, '10:00'))
      expect(row.endsAt.toISOString()).toBe(isoAt(date, '12:00'))

      const audits = await t.prisma.auditLog.findMany({ where: { resourceType: 'internal_schedule', resourceId: id } })
      expect(audits).toEqual([expect.objectContaining({ action: 'internal_schedule.created', actorId: adminId })])
    })

    it('整天行程：忽略起訖時間，存台北當日 00:00 到次日 00:00；空白或省略的備註存 null', async () => {
      const date = futureDate(6)
      const response = await create({ title: '大掃除', note: '   ', date, allDay: true, startTime: '10:00', endTime: '09:00' })
      expect(response.status).toBe(201)
      expect(readPath(response.body, 'data')).toMatchObject({
        title: '大掃除',
        note: null,
        allDay: true,
        date,
        startTime: null,
        endTime: null,
        startsAt: taipeiStartOfDay(date).toISOString(),
        endsAt: taipeiStartOfDay(addDays(date, 1)).toISOString(),
      })
      const id = readString(response.body, 'data', 'id')
      const row = await t.prisma.internalSchedule.findUniqueOrThrow({ where: { id } })
      expect(row.allDay).toBe(true)
      expect(row.note).toBeNull()
      expect(row.startsAt.toISOString()).toBe(taipeiStartOfDay(date).toISOString())
      expect(row.endsAt.toISOString()).toBe(taipeiStartOfDay(addDays(date, 1)).toISOString())

      const withoutNote = await create({ title: '休館', date: futureDate(7), allDay: true }).expect(201)
      expect(readPath(withoutNote.body, 'data', 'note')).toBeNull()
    })

    it('過去的日期也可以新增（補登）', async () => {
      const past = futureDate(-30)
      const timed = await create({ title: '補登會議', date: past, allDay: false, startTime: '14:00', endTime: '15:00' })
      expect(timed.status).toBe(201)
      expect(readPath(timed.body, 'data', 'date')).toBe(past)
      const allDay = await create({ title: '補登休館', date: futureDate(-1), allDay: true })
      expect(allDay.status).toBe(201)
      expect(await t.prisma.internalSchedule.count()).toBe(2)
    })

    it('驗證：標題 1～60 字、備註最多 500 字、日期格式、allDay 必填、計時行程需起訖時間', async () => {
      const date = futureDate(3)
      const cases: Array<[Record<string, unknown>, string]> = [
        [{ date, allDay: true }, 'title'],
        [{ title: '   ', date, allDay: true }, 'title'],
        [{ title: '字'.repeat(61), date, allDay: true }, 'title'],
        [{ title: '開會', note: '字'.repeat(501), date, allDay: true }, 'note'],
        [{ title: '開會', date: '2026-02-30', allDay: true }, 'date'],
        [{ title: '開會', allDay: true }, 'date'],
        [{ title: '開會', date }, 'allDay'],
        [{ title: '開會', date, allDay: false, endTime: '10:00' }, 'startTime'],
        [{ title: '開會', date, allDay: false, startTime: '10:00' }, 'endTime'],
        [{ title: '開會', date, allDay: false, startTime: '9:00', endTime: '10:00' }, 'startTime'],
        [{ title: '開會', date, allDay: false, startTime: '09:00', endTime: '24:30' }, 'endTime'],
      ]
      for (const [body, field] of cases) {
        const response = await create(body)
        expect(response.status, JSON.stringify(body)).toBe(400)
        expect(errorCode(response.body)).toBe('VALIDATION_ERROR')
        expect(fieldErrorKeys(response.body), JSON.stringify(body)).toContain(field)
      }

      // 結束不晚於開始：錯誤標在 endTime
      for (const [startTime, endTime] of [
        ['10:00', '10:00'],
        ['11:00', '10:00'],
      ]) {
        const response = await create({ title: '開會', date, allDay: false, startTime, endTime })
        expect(response.status).toBe(400)
        expect(errorCode(response.body)).toBe('VALIDATION_ERROR')
        expect(readPath(response.body, 'error', 'fieldErrors', 'endTime')).toEqual(['結束時間必須晚於開始時間'])
      }
      expect(await t.prisma.internalSchedule.count()).toBe(0)
      expect(await t.prisma.auditLog.count({ where: { resourceType: 'internal_schedule' } })).toBe(0)

      // 邊界：60 字標題、500 字備註可以
      const longest = await create({ title: '字'.repeat(60), note: '字'.repeat(500), date, allDay: true })
      expect(longest.status).toBe(201)
    })
  })

  describe('列表', () => {
    it('回傳與日期區間有交集的行程，依開始時間、id 排序；相接（前一天整天）不算', async () => {
      const day = futureDate(10)
      const prev = addDays(day, -1)
      const next = addDays(day, 1)
      const prevAllDay = await createSchedule(t.prisma, { date: prev, title: '前一天整天' })
      const prevLate = await createSchedule(t.prisma, { date: prev, title: '前一天晚上', startTime: '22:00', endTime: '23:59' })
      const morning = await createSchedule(t.prisma, { date: day, title: '早上', startTime: '08:00', endTime: '09:00' })
      const allDay = await createSchedule(t.prisma, { date: day, title: '整天', note: '內部說明' })
      const nextEarly = await createSchedule(t.prisma, { date: next, title: '隔天凌晨', startTime: '00:00', endTime: '01:00' })
      const nextAllDay = await createSchedule(t.prisma, { date: next, title: '隔天整天' })
      const nextNoon = await createSchedule(t.prisma, { date: next, title: '隔天中午', startTime: '12:00', endTime: '13:00' })
      await createSchedule(t.prisma, { date: addDays(day, 2), title: '後天' })

      const response = await admin.get(SCHEDULES_PATH).query({ from: day, to: next }).expect(200)
      // 隔天凌晨與隔天整天的開始時間相同，依 id 排序
      const sameStart = [nextEarly, nextAllDay].sort()
      expect(pluck(response.body, 'id')).toEqual([allDay, morning, ...sameStart, nextNoon])

      const list = readPath(response.body, 'data')
      expect(Array.isArray(list) ? list.map(keysOf) : []).toEqual(Array(5).fill(SCHEDULE_DTO_KEYS))
      expect(readPath(list, '0')).toMatchObject({
        id: allDay,
        title: '整天',
        note: '內部說明',
        allDay: true,
        date: day,
        startTime: null,
        endTime: null,
        startsAt: taipeiStartOfDay(day).toISOString(),
        endsAt: taipeiStartOfDay(next).toISOString(),
        version: 1,
      })
      expect(readPath(list, '1')).toMatchObject({ id: morning, allDay: false, date: day, startTime: '08:00', endTime: '09:00' })

      const single = await admin.get(SCHEDULES_PATH).query({ from: prev, to: prev }).expect(200)
      expect(pluck(single.body, 'id')).toEqual([prevAllDay, prevLate])

      const empty = await admin.get(SCHEDULES_PATH).query({ from: futureDate(30), to: futureDate(31) }).expect(200)
      expect(readPath(empty.body, 'data')).toEqual([])
    })

    it('日期區間必填、格式正確、起日不可晚於迄日、最長 93 天', async () => {
      const from = futureDate(0)
      const invalidQueries: Array<Record<string, string>> = [
        {},
        { from },
        { to: from },
        { from: '2026-13-01', to: from },
        { from, to: addDays(from, -1) },
        { from, to: addDays(from, 93) },
      ]
      for (const query of invalidQueries) {
        const response = await admin.get(SCHEDULES_PATH).query(query)
        expect(response.status, JSON.stringify(query)).toBe(400)
        expect(errorCode(response.body)).toBe('VALIDATION_ERROR')
      }
      await admin.get(SCHEDULES_PATH).query({ from, to: addDays(from, 92) }).expect(200)
      await admin.get(SCHEDULES_PATH).query({ from, to: from }).expect(200)
    })
  })

  describe('單筆', () => {
    it('取得行程；不存在或識別碼格式錯誤回 404', async () => {
      const date = futureDate(3)
      const id = await createSchedule(t.prisma, { date, title: '開會', note: '三樓', startTime: '09:30', endTime: '11:00' })
      const response = await admin.get(`${SCHEDULES_PATH}/${id}`).expect(200)
      expect(keysOf(readPath(response.body, 'data'))).toEqual(SCHEDULE_DTO_KEYS)
      expect(readPath(response.body, 'data')).toMatchObject({
        id,
        title: '開會',
        note: '三樓',
        allDay: false,
        date,
        startTime: '09:30',
        endTime: '11:00',
        startsAt: isoAt(date, '09:30'),
        endsAt: isoAt(date, '11:00'),
        version: 1,
      })

      const missing = await admin.get(`${SCHEDULES_PATH}/${MISSING_ID}`)
      expect(missing.status).toBe(404)
      expect(errorCode(missing.body)).toBe('NOT_FOUND')
      expect(readPath(missing.body, 'error', 'message')).toBe('找不到此內部行程')

      const malformed = await admin.get(`${SCHEDULES_PATH}/not-a-uuid`)
      expect(malformed.status).toBe(404)
      expect(errorCode(malformed.body)).toBe('NOT_FOUND')
    })
  })

  describe('修改', () => {
    it('版本檢查、只改部分欄位沿用原值、整天與計時互換、寫入稽核', async () => {
      const date = futureDate(5)
      const created = await create({ title: '開會', note: '備註', date, allDay: false, startTime: '10:00', endTime: '12:00' }).expect(201)
      const id = readString(created.body, 'data', 'id')
      const createdAt = readString(created.body, 'data', 'createdAt')

      // 只改結束時間：沿用原本的開始時間
      const endOnly = await patch(id, { expectedVersion: 1, endTime: '13:00' })
      expect(endOnly.status).toBe(200)
      expect(readPath(endOnly.body, 'data')).toMatchObject({
        title: '開會',
        note: '備註',
        date,
        startTime: '10:00',
        endTime: '13:00',
        endsAt: isoAt(date, '13:00'),
        version: 2,
        createdAt,
      })

      // 結束早於原本的開始
      const reversed = await patch(id, { expectedVersion: 2, endTime: '09:00' })
      expect(reversed.status).toBe(400)
      expect(errorCode(reversed.body)).toBe('VALIDATION_ERROR')
      expect(fieldErrorKeys(reversed.body)).toContain('endTime')

      // 版本過期
      const stale = await patch(id, { expectedVersion: 1, title: '過期' })
      expect(stale.status).toBe(409)
      expect(errorCode(stale.body)).toBe('EDIT_CONFLICT')

      // 改日期：保留時間
      const newDate = futureDate(8)
      const moved = await patch(id, { expectedVersion: 2, date: newDate })
      expect(moved.status).toBe(200)
      expect(readPath(moved.body, 'data')).toMatchObject({
        date: newDate,
        startTime: '10:00',
        endTime: '13:00',
        startsAt: isoAt(newDate, '10:00'),
        endsAt: isoAt(newDate, '13:00'),
        version: 3,
      })

      // 改為整天
      const toAllDay = await patch(id, { expectedVersion: 3, allDay: true })
      expect(toAllDay.status).toBe(200)
      expect(readPath(toAllDay.body, 'data')).toMatchObject({
        allDay: true,
        date: newDate,
        startTime: null,
        endTime: null,
        startsAt: taipeiStartOfDay(newDate).toISOString(),
        endsAt: taipeiStartOfDay(addDays(newDate, 1)).toISOString(),
        version: 4,
      })

      // 從整天改回計時：兩個時間都要給
      const noTimes = await patch(id, { expectedVersion: 4, allDay: false })
      expect(noTimes.status).toBe(400)
      expect(errorCode(noTimes.body)).toBe('VALIDATION_ERROR')
      const noEnd = await patch(id, { expectedVersion: 4, allDay: false, startTime: '14:00' })
      expect(noEnd.status).toBe(400)
      expect(fieldErrorKeys(noEnd.body)).toContain('endTime')

      const toTimed = await patch(id, { expectedVersion: 4, allDay: false, startTime: '14:00', endTime: '15:30' })
      expect(toTimed.status).toBe(200)
      expect(readPath(toTimed.body, 'data')).toMatchObject({
        allDay: false,
        date: newDate,
        startTime: '14:00',
        endTime: '15:30',
        startsAt: isoAt(newDate, '14:00'),
        endsAt: isoAt(newDate, '15:30'),
        version: 5,
      })

      // 標題去除空白、備註清空
      const renamed = await patch(id, { expectedVersion: 5, title: '  新標題 ', note: null })
      expect(renamed.status).toBe(200)
      expect(readPath(renamed.body, 'data')).toMatchObject({ title: '新標題', note: null, version: 6 })

      // 沒有實際變更：版本不變、不寫稽核
      const same = await patch(id, { expectedVersion: 6, title: '新標題', startTime: '14:00' })
      expect(same.status).toBe(200)
      expect(readPath(same.body, 'data')).toMatchObject({ title: '新標題', startTime: '14:00', endTime: '15:30', version: 6 })

      const blankTitle = await patch(id, { expectedVersion: 6, title: '   ' })
      expect(blankTitle.status).toBe(400)
      expect(fieldErrorKeys(blankTitle.body)).toContain('title')
      const noVersion = await patch(id, { title: '沒有版本' })
      expect(noVersion.status).toBe(400)
      expect(fieldErrorKeys(noVersion.body)).toContain('expectedVersion')

      const row = await t.prisma.internalSchedule.findUniqueOrThrow({ where: { id } })
      expect(row).toMatchObject({ title: '新標題', note: null, allDay: false, version: 6 })
      expect(row.startsAt.toISOString()).toBe(isoAt(newDate, '14:00'))

      const fetched = await admin.get(`${SCHEDULES_PATH}/${id}`).expect(200)
      expect(readPath(fetched.body, 'data', 'version')).toBe(6)

      expect(await auditActions(id)).toEqual([
        'internal_schedule.created',
        'internal_schedule.updated',
        'internal_schedule.updated',
        'internal_schedule.updated',
        'internal_schedule.updated',
        'internal_schedule.updated',
      ])
    })

    it('不存在的行程回 404', async () => {
      const response = await patch(MISSING_ID, { expectedVersion: 1, title: '不存在' })
      expect(response.status).toBe(404)
      expect(errorCode(response.body)).toBe('NOT_FOUND')
    })
  })

  describe('刪除', () => {
    it('版本檢查、204、不存在回 404、寫入稽核', async () => {
      const created = await create({ title: '暫定', date: futureDate(3), allDay: true }).expect(201)
      const id = readString(created.body, 'data', 'id')

      const stale = await remove(id, 2)
      expect(stale.status).toBe(409)
      expect(errorCode(stale.body)).toBe('EDIT_CONFLICT')
      const noVersion = await remove(id)
      expect(noVersion.status).toBe(400)
      expect(errorCode(noVersion.body)).toBe('VALIDATION_ERROR')
      expect(await t.prisma.internalSchedule.count()).toBe(1)

      const deleted = await remove(id, 1)
      expect(deleted.status).toBe(204)
      expect(await t.prisma.internalSchedule.count()).toBe(0)

      const again = await remove(id, 1)
      expect(again.status).toBe(404)
      expect(errorCode(again.body)).toBe('NOT_FOUND')
      const missing = await remove(MISSING_ID, 1)
      expect(missing.status).toBe(404)
      const fetched = await admin.get(`${SCHEDULES_PATH}/${id}`)
      expect(fetched.status).toBe(404)

      expect(await auditActions(id)).toEqual(['internal_schedule.created', 'internal_schedule.deleted'])
      const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'internal_schedule.deleted' } })
      expect(audit.actorId).toBe(adminId)
    })
  })

  describe('登入與 CSRF', () => {
    it('未登入一律 401；已登入但缺少／錯誤 CSRF token 或跨站 Origin 的變更請求回 403，資料不變', async () => {
      const date = futureDate(3)
      const id = await createSchedule(t.prisma, { date, title: '原標題' })
      const reads: EndpointCall[] = [
        { method: 'get', path: SCHEDULES_PATH, query: { from: date, to: date } },
        { method: 'get', path: `${SCHEDULES_PATH}/${id}` },
      ]
      const writes: EndpointCall[] = [
        { method: 'post', path: SCHEDULES_PATH, body: { title: '新行程', date, allDay: true } },
        { method: 'patch', path: `${SCHEDULES_PATH}/${id}`, body: { expectedVersion: 1, title: '改標題' } },
        { method: 'delete', path: `${SCHEDULES_PATH}/${id}`, query: { expectedVersion: 1 } },
      ]

      const anonymous = await anonymousAgent(t)
      for (const call of [...reads, ...writes]) {
        const response = await sendCall(anonymous, call)
        expect(response.status, `${call.method} ${call.path}`).toBe(401)
        expect(errorCode(response.body)).toBe('UNAUTHENTICATED')
      }

      for (const call of writes) {
        const withoutToken = await sendCall(admin, call, { unset: CSRF_HEADER })
        expect(withoutToken.status, `${call.method} ${call.path}（無 token）`).toBe(403)
        expect(errorCode(withoutToken.body)).toBe('CSRF_INVALID')
        const wrongToken = await sendCall(admin, call, { headers: { [CSRF_HEADER]: 'wrong-token' } })
        expect(wrongToken.status, `${call.method} ${call.path}（錯誤 token）`).toBe(403)
        expect(errorCode(wrongToken.body)).toBe('CSRF_INVALID')
        const crossSite = await sendCall(admin, call, { headers: { Origin: 'http://evil.example' } })
        expect(crossSite.status, `${call.method} ${call.path}（跨站 Origin）`).toBe(403)
        expect(errorCode(crossSite.body)).toBe('CSRF_INVALID')
      }

      const row = await t.prisma.internalSchedule.findUniqueOrThrow({ where: { id } })
      expect(row).toMatchObject({ title: '原標題', version: 1 })
      expect(await t.prisma.internalSchedule.count()).toBe(1)
      expect(await t.prisma.auditLog.count({ where: { resourceType: 'internal_schedule' } })).toBe(0)

      // 正常的 agent 仍可使用（確認上面不是因為 agent 壞掉）
      await admin.get(`${SCHEDULES_PATH}/${id}`).expect(200)
    })
  })
})
