import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { normalizeCreateRequest } from './appointments.service'
import type { CreateAppointmentDto } from './dto/appointment.dto'
import { computeRequestHash, type NormalizedAppointmentRequest, normalizeOptionalText } from './request-hash'

const base: NormalizedAppointmentRequest = {
  serviceId: '11111111-1111-4111-8111-111111111111',
  slotId: '22222222-2222-4222-8222-222222222222',
  slotCount: 1,
  participantName: '王小明',
  phone: '0912345678',
  lineId: null,
  note: null,
}

function dto(overrides: Partial<CreateAppointmentDto> = {}): CreateAppointmentDto {
  return {
    serviceId: base.serviceId,
    slotId: base.slotId,
    participantName: base.participantName,
    phone: base.phone,
    ...overrides,
  }
}

describe('computeRequestHash', () => {
  it('相同內容得到相同 hash（64 位 hex）', () => {
    const hash = computeRequestHash(base)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(computeRequestHash({ ...base })).toBe(hash)
  })

  it('任何欄位不同都會改變 hash', () => {
    const hash = computeRequestHash(base)
    expect(computeRequestHash({ ...base, participantName: '王小華' })).not.toBe(hash)
    expect(computeRequestHash({ ...base, phone: '0912345679' })).not.toBe(hash)
    expect(computeRequestHash({ ...base, slotId: '33333333-3333-4333-8333-333333333333' })).not.toBe(hash)
    expect(computeRequestHash({ ...base, serviceId: '44444444-4444-4444-8444-444444444444' })).not.toBe(hash)
    expect(computeRequestHash({ ...base, lineId: 'line' })).not.toBe(hash)
    expect(computeRequestHash({ ...base, note: '備註' })).not.toBe(hash)
  })

  it('null 與空字串欄位不會互相混淆', () => {
    expect(computeRequestHash({ ...base, lineId: null, note: 'x' })).not.toBe(
      computeRequestHash({ ...base, lineId: 'x', note: null }),
    )
  })

  it('時段數不同會改變 hash；單一時段與加入時段數前的算法相同（既有 key 重送不受影響）', () => {
    const legacy = createHash('sha256')
      .update(JSON.stringify(['appointment-request:v1', base.serviceId, base.slotId, base.participantName, base.phone, null, null]))
      .digest('hex')
    expect(computeRequestHash(base)).toBe(legacy)
    expect(computeRequestHash({ ...base, slotCount: 2 })).not.toBe(legacy)
    expect(computeRequestHash({ ...base, slotCount: 3 })).not.toBe(computeRequestHash({ ...base, slotCount: 2 }))
  })

  it('UUID 大小寫不影響', () => {
    expect(computeRequestHash({ ...base, serviceId: base.serviceId.toUpperCase() })).toBe(computeRequestHash(base))
  })
})

describe('normalizeCreateRequest', () => {
  it('正規化後的等價輸入得到相同 hash（電話格式、前後空白、空白選填欄位）', () => {
    const a = normalizeCreateRequest(dto({ phone: '0912-345-678', lineId: '', note: '   ' }))
    const b = normalizeCreateRequest(dto({ phone: '+886 912 345 678', participantName: ' 王小明 ' }))
    expect(a).toEqual(base)
    expect(computeRequestHash(a)).toBe(computeRequestHash(b))
  })

  it('時段數預設為 1，有帶時保留', () => {
    expect(normalizeCreateRequest(dto()).slotCount).toBe(1)
    expect(normalizeCreateRequest(dto({ slotCount: 3 })).slotCount).toBe(3)
  })

  it('Unicode NFC 正規化', () => {
    const decomposed = 'Café'
    const composed = 'Café'
    expect(computeRequestHash(normalizeCreateRequest(dto({ participantName: decomposed })))).toBe(
      computeRequestHash(normalizeCreateRequest(dto({ participantName: composed }))),
    )
  })

  it('無效電話回 VALIDATION_ERROR 並標示 phone 欄位', () => {
    expect(() => normalizeCreateRequest(dto({ phone: '12345' }))).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR', fieldErrors: { phone: [expect.any(String)] } }),
    )
  })

  it('normalizeOptionalText 空白視為 null', () => {
    expect(normalizeOptionalText('  ')).toBeNull()
    expect(normalizeOptionalText(undefined)).toBeNull()
    expect(normalizeOptionalText(' a ')).toBe('a')
  })
})
