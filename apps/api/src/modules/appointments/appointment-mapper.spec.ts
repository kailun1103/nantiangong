import { describe, expect, it } from 'vitest'
import { allowedTargetStatuses, buildAppointmentOrderBy, buildAppointmentWhere, isWaitingOverdue, OVERDUE_MS, toServiceRef } from './appointment-mapper'

// 後台預約的狀態機、逾時提醒與列表篩選（implementation-plan §7.2）

// 2026-12-12 10:00 台北（UTC 02:00）
const NOW = new Date('2026-12-12T02:00:00Z')

describe('allowedTargetStatuses（狀態機）', () => {
  it('待確認可確認、不受理或取消', () => {
    expect(allowedTargetStatuses('PENDING', new Date('2026-12-20T01:00:00Z'), NOW)).toEqual(['CONFIRMED', 'REJECTED', 'CANCELLED'])
  })

  it('已確認：時段開始前只能取消；開始的那一刻起才可標記完成', () => {
    expect(allowedTargetStatuses('CONFIRMED', new Date(NOW.getTime() + 1), NOW)).toEqual(['CANCELLED'])
    expect(allowedTargetStatuses('CONFIRMED', NOW, NOW)).toEqual(['COMPLETED', 'CANCELLED'])
    expect(allowedTargetStatuses('CONFIRMED', new Date(NOW.getTime() - 1), NOW)).toEqual(['COMPLETED', 'CANCELLED'])
  })

  it('完成、取消、不受理都是終態，不能再轉換', () => {
    for (const status of ['COMPLETED', 'CANCELLED', 'REJECTED'] as const) {
      expect(allowedTargetStatuses(status, new Date(NOW.getTime() - 1), NOW)).toEqual([])
    }
  })
})

describe('isWaitingOverdue（待確認超過 24 小時提醒）', () => {
  it('剛好 24 小時起提醒，未滿不提醒；只看待確認', () => {
    const createdAt = new Date(NOW.getTime() - OVERDUE_MS)
    const personalDataErasedAt = null
    expect(isWaitingOverdue({ status: 'PENDING', createdAt, personalDataErasedAt }, NOW)).toBe(true)
    expect(isWaitingOverdue({ status: 'PENDING', createdAt: new Date(createdAt.getTime() + 1), personalDataErasedAt }, NOW)).toBe(false)
    expect(isWaitingOverdue({ status: 'CONFIRMED', createdAt, personalDataErasedAt }, NOW)).toBe(false)
    // 個資已清除的舊預約不再提醒
    expect(isWaitingOverdue({ status: 'PENDING', createdAt, personalDataErasedAt: NOW }, NOW)).toBe(false)
  })
})

describe('buildAppointmentWhere（列表與匯出共用的篩選）', () => {
  it('沒有條件時不篩選', () => {
    expect(buildAppointmentWhere({ page: 1, pageSize: 20 }, NOW)).toEqual({})
  })

  it('日期以台北日界線換算：只給開始日或只給結束日也可以', () => {
    expect(buildAppointmentWhere({ page: 1, pageSize: 20, from: '2026-12-15' }, NOW)).toEqual({
      AND: [{ slot: { startsAt: { gte: new Date('2026-12-14T16:00:00Z') } } }],
    })
    // 結束日含當天：小於隔天台北 00:00
    expect(buildAppointmentWhere({ page: 1, pageSize: 20, to: '2026-12-15' }, NOW)).toEqual({
      AND: [{ slot: { startsAt: { lt: new Date('2026-12-15T16:00:00Z') } } }],
    })
  })

  it('結束日早於開始日回欄位錯誤', () => {
    expect(() => buildAppointmentWhere({ page: 1, pageSize: 20, from: '2026-12-15', to: '2026-12-14' }, NOW)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR', fieldErrors: { to: ['結束日期不可早於開始日期'] } }),
    )
  })

  it('逾時篩選只找 24 小時前建立的待確認', () => {
    expect(buildAppointmentWhere({ page: 1, pageSize: 20, overdue: true }, NOW)).toEqual({
      AND: [{ status: 'PENDING', personalDataErasedAt: null, createdAt: { lte: new Date(NOW.getTime() - OVERDUE_MS) } }],
    })
  })

  it('關鍵字比對姓名與編號；至少 3 個數字時才比對電話（電話以正規化後的數字比對）', () => {
    expect(buildAppointmentWhere({ page: 1, pageSize: 20, q: ' 王 ' }, NOW)).toEqual({
      AND: [
        {
          OR: [
            { participantName: { contains: '王', mode: 'insensitive' } },
            { reference: { contains: '王', mode: 'insensitive' } },
          ],
        },
      ],
    })
    const phone = buildAppointmentWhere({ page: 1, pageSize: 20, q: '+886 912-345' }, NOW)
    expect(phone).toEqual({
      AND: [
        {
          OR: [
            { participantName: { contains: '+886 912-345', mode: 'insensitive' } },
            { reference: { contains: '+886 912-345', mode: 'insensitive' } },
            { phoneNormalized: { contains: '0912345' } },
          ],
        },
      ],
    })
    // 只有空白的關鍵字不篩選；服務 id 轉小寫
    expect(buildAppointmentWhere({ page: 1, pageSize: 20, q: '   ', serviceId: 'ABCDEF00-0000-4000-8000-000000000000' }, NOW)).toEqual({
      AND: [{ serviceId: 'abcdef00-0000-4000-8000-000000000000' }],
    })
  })
})

describe('buildAppointmentOrderBy', () => {
  it('預設依時段開始時間；同時間依申請先後，最後以 id 固定順序', () => {
    expect(buildAppointmentOrderBy({ page: 1, pageSize: 20 })).toEqual([{ slot: { startsAt: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }])
  })

  it('可依申請時間或最後更新排序，並指定方向', () => {
    expect(buildAppointmentOrderBy({ page: 1, pageSize: 20, sort: 'createdAt', order: 'desc' })).toEqual([{ createdAt: 'desc' }, { id: 'asc' }])
    expect(buildAppointmentOrderBy({ page: 1, pageSize: 20, sort: 'updatedAt', order: 'desc' })).toEqual([{ updatedAt: 'desc' }, { id: 'asc' }])
  })
})

describe('toServiceRef', () => {
  it('找不到服務時（例如已刪除）回空字串，不讓整筆預約讀取失敗', () => {
    expect(toServiceRef(new Map(), 'gone')).toEqual({ id: 'gone', code: '', name: '' })
  })
})
