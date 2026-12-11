import { describe, expect, it } from 'vitest'
import { anchorIndex, formatDuration, nearestOptionIndex, parseTimeInput, timeOptions, typingTarget } from './timeInput'

describe('時間選單選項', () => {
  it('整天 00:00 到 23:55 每 5 分鐘一格', () => {
    const options = timeOptions()
    expect(options).toHaveLength(288)
    expect(options[0]).toEqual({ value: '00:00' })
    expect(options[1]).toEqual({ value: '00:05' })
    expect(options.at(-1)).toEqual({ value: '23:55' })
  })

  it('結束時間只列晚於開始的時間，並標示活動長度', () => {
    const options = timeOptions('09:00')
    expect(options[0]).toEqual({ value: '09:05', duration: '5 分鐘' })
    expect(options.find((o) => o.value === '10:00')?.duration).toBe('1 小時')
    expect(options.find((o) => o.value === '10:30')?.duration).toBe('1 小時 30 分鐘')
    expect(options.at(-1)).toEqual({ value: '23:55', duration: '14 小時 55 分鐘' })
  })

  it('開始時間不在 5 分鐘格上，長度照實際分鐘計算', () => {
    expect(timeOptions('10:33')[0]).toEqual({ value: '10:35', duration: '2 分鐘' })
  })

  it('開始時間在最後一格或更晚時沒有選項', () => {
    expect(timeOptions('23:55')).toEqual([])
    expect(timeOptions('23:58')).toEqual([])
    expect(timeOptions('23:00')).toHaveLength(11)
  })

  it('開始時間格式不對時當作沒填', () => {
    expect(timeOptions('9:00')).toHaveLength(288)
  })
})

describe('活動長度', () => {
  it('依長短組合小時與分鐘', () => {
    expect(formatDuration(45)).toBe('45 分鐘')
    expect(formatDuration(120)).toBe('2 小時')
    expect(formatDuration(95)).toBe('1 小時 35 分鐘')
  })
})

describe('打開選單時的位置', () => {
  const all = timeOptions()

  it('已填時間：捲到該時間，不在格上就到下一格', () => {
    expect(all[anchorIndex(all, '14:30')].value).toBe('14:30')
    expect(all[anchorIndex(all, '10:33')].value).toBe('10:35')
  })

  it('清晨與深夜的時間也在選單上', () => {
    expect(all[anchorIndex(all, '04:00')].value).toBe('04:00')
    expect(all[anchorIndex(all, '23:30')].value).toBe('23:30')
  })

  it('比最後一格還晚：捲到最後一格', () => {
    expect(all[anchorIndex(all, '23:58')].value).toBe('23:55')
  })

  it('沒填：開始欄位捲到 09:00，結束欄位捲到開始後一小時', () => {
    expect(all[anchorIndex(all, '')].value).toBe('09:00')
    const after = timeOptions('13:15')
    expect(after[anchorIndex(after, '', '13:15')].value).toBe('14:15')
  })

  it('沒有選項時回傳 -1', () => {
    expect(nearestOptionIndex([], '09:00')).toBe(-1)
  })
})

describe('解析輸入的時間', () => {
  it.each([
    ['09:30', '09:30'],
    ['9:30', '09:30'],
    ['9.30', '09:30'],
    ['930', '09:30'],
    ['0930', '09:30'],
    ['1430', '14:30'],
    ['9', '09:00'],
    ['14', '14:00'],
    ['0', '00:00'],
    ['23:59', '23:59'],
    ['9點', '09:00'],
    ['9點半', '09:30'],
    ['9點30', '09:30'],
    ['9點5分', '09:05'],
    ['14時30分', '14:30'],
    ['１４：３０', '14:30'],
    [' 9 : 30 ', '09:30'],
  ])('%s → %s', (input, expected) => {
    expect(parseTimeInput(input)).toBe(expected)
  })

  it.each([
    ['下午3點', '15:00'],
    ['下午 3:30', '15:30'],
    ['晚上7點半', '19:30'],
    ['上午9點', '09:00'],
    ['上午12點', '00:00'],
    ['中午12點', '12:00'],
    ['3pm', '15:00'],
    ['9am', '09:00'],
    ['下午15:00', '15:00'],
  ])('上午／下午寫法 %s → %s', (input, expected) => {
    expect(parseTimeInput(input)).toBe(expected)
  })

  it('空白回傳空字串', () => {
    expect(parseTimeInput('')).toBe('')
    expect(parseTimeInput('   ')).toBe('')
  })

  it.each(['24:00', '9:5', '9:60', '2400', '960', '12345', 'abc', '下午', '上午15點', '下午0點'])('看不懂的輸入 %s 回傳 null', (input) => {
    expect(parseTimeInput(input)).toBeNull()
  })
})

describe('打字途中的選單位置', () => {
  it('三位數先當成「兩位小時＋分鐘十位」捲動，不標示', () => {
    expect(typingTarget('143')).toEqual({ time: '14:30', exact: false })
    expect(typingTarget('103')).toEqual({ time: '10:30', exact: false })
  })

  it('前兩位不是小時時照一般解析', () => {
    expect(typingTarget('930')).toEqual({ time: '09:30', exact: true })
  })

  it('能解析的輸入直接對到該時間', () => {
    expect(typingTarget('14')).toEqual({ time: '14:00', exact: true })
    expect(typingTarget('1430')).toEqual({ time: '14:30', exact: true })
  })

  it('看不懂或空白時不捲動', () => {
    expect(typingTarget('')).toBeNull()
    expect(typingTarget('9:')).toBeNull()
  })
})
