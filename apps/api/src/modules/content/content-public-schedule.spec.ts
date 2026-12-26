import { describe, expect, it } from 'vitest'
import { publicSchedule } from './content-public.mapper'
import type { ServiceScheduleDto } from './dto/payloads.dto'

const group = (patch: Partial<ServiceScheduleDto['groups'][number]> = {}) => ({
  name: '麒麟日',
  audience: '',
  summary: '',
  description: '',
  dates: [],
  ...patch,
})
const schedule = (patch: Partial<ServiceScheduleDto> = {}): ServiceScheduleDto => ({ title: '', note: '', groups: [], annualSignup: '', ...patch })

describe('publicSchedule：官網拿到的節日與日期表', () => {
  it('日期由早到晚，空白文字轉成 null，沒有名稱的節日不公開', () => {
    const source = schedule({
      title: ' 丁未年 十個吉日 ',
      groups: [group({ audience: '主旺男', dates: ['2027-03-25', '2027-02-25'] }), group({ name: ' ', dates: ['2027-01-01'] })],
    })
    expect(publicSchedule(source)).toEqual({
      title: '丁未年 十個吉日',
      note: null,
      groups: [{ name: '麒麟日', audience: '主旺男', summary: null, description: null, dates: ['2027-02-25', '2027-03-25'] }],
      annualSignup: null,
    })
    // 不改動保存的內容
    expect(source.groups[0]?.dates).toEqual(['2027-03-25', '2027-02-25'])
  })

  it('沒有設定、舊資料沒有欄位、或節日與全年報名都沒填：一律為 null', () => {
    expect(publicSchedule(null)).toBeNull()
    expect(publicSchedule(undefined)).toBeNull()
    expect(publicSchedule(schedule({ title: '丁未年', groups: [group({ name: '' })] }))).toBeNull()
  })

  it('只填全年報名時仍顯示', () => {
    expect(publicSchedule(schedule({ annualSignup: '報了全年' }))).toMatchObject({ groups: [], annualSignup: '報了全年' })
  })
})
