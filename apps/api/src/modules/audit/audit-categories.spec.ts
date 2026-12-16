import { describe, expect, it } from 'vitest'
import { categorizeAudit } from './audit-categories'

describe('操作紀錄分類：時段行事曆', () => {
  it('內部行程與時段的刪除、批次操作歸在時段類', () => {
    expect(categorizeAudit('internal_schedule', 'internal_schedule.created')).toBe('slot')
    expect(categorizeAudit('internal_schedule', 'internal_schedule.deleted')).toBe('slot')
    expect(categorizeAudit('appointment_slot', 'slot.deleted')).toBe('slot')
    expect(categorizeAudit('appointment_slot', 'slot.bulk_deleted')).toBe('slot')
    expect(categorizeAudit('appointment_slot', 'slot.batch_created')).toBe('slot')
  })
})
