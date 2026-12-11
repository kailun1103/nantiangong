/*
 * 後台時間欄位（TimeField）的純函式：24 小時制 HH:mm、選單選項、活動長度與輸入解析。
 * 選單整天每 5 分鐘一格（00:00–23:55）；直接輸入則接受 00:00–23:59 任一分鐘。
 */

export const TIME_STEP_MINUTES = 5
export const LIST_START = '00:00'
export const LIST_END = '23:55'
/** 開始時間未填時，打開選單先捲到這個時間 */
export const DEFAULT_ANCHOR = '09:00'

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/
const pad = (n: number) => String(n).padStart(2, '0')

export function isTime(value: string): boolean {
  return TIME.test(value)
}

/** HH:mm → 當天第幾分鐘；格式不對回傳 null */
export function toMinutes(value: string): number | null {
  const match = TIME.exec(value)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

export function fromMinutes(total: number): string {
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
}

/** 活動長度：45 分鐘、2 小時、1 小時 30 分鐘（與 formatWaitingTime 同樣寫法） */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} 分鐘`
  return rest === 0 ? `${hours} 小時` : `${hours} 小時 ${rest} 分鐘`
}

export interface TimeOption {
  value: string
  /** 結束時間選單：距開始時間的長度 */
  duration?: string
}

/**
 * 選單選項：00:00–23:55 每 5 分鐘一格。
 * 給了 after（開始時間）時只列出晚於它的時間，並標示活動長度。
 */
export function timeOptions(after?: string | null): TimeOption[] {
  const first = toMinutes(LIST_START) ?? 0
  const last = toMinutes(LIST_END) ?? 0
  const start = after ? toMinutes(after) : null
  const options: TimeOption[] = []
  for (let m = first; m <= last; m += TIME_STEP_MINUTES) {
    if (start === null) options.push({ value: fromMinutes(m) })
    else if (m > start) options.push({ value: fromMinutes(m), duration: formatDuration(m - start) })
  }
  return options
}

/** 第一個不早於 time 的選項；都比它早就回傳最後一個，沒有選項回傳 -1 */
export function nearestOptionIndex(options: TimeOption[], time: string): number {
  if (options.length === 0) return -1
  const index = options.findIndex((o) => o.value >= time)
  return index === -1 ? options.length - 1 : index
}

/** 打開選單時先捲到哪一格：已填的時間、結束欄位為開始後一小時、否則 09:00 */
export function anchorIndex(options: TimeOption[], value: string, after?: string | null): number {
  if (isTime(value)) return nearestOptionIndex(options, value)
  const start = after ? toMinutes(after) : null
  if (start !== null) return nearestOptionIndex(options, fromMinutes(Math.min(start + 60, 23 * 60 + 59)))
  return nearestOptionIndex(options, DEFAULT_ANCHOR)
}

const AM = /^(上午|早上|清晨|凌晨|am|a\.m\.)/
const PM = /^(下午|中午|傍晚|晚上|pm|p\.m\.)/
const AM_SUFFIX = /(am|a\.m\.)$/
const PM_SUFFIX = /(pm|p\.m\.)$/

function clock(hour: number, minute: number, meridiem: 'am' | 'pm' | null): string | null {
  let h = hour
  if (meridiem) {
    if (h < 1 || h > 12) {
      // 「下午 15:00」這類重複標示仍照 24 小時制理解
      if (meridiem === 'pm' && h >= 13 && h <= 23) return minute <= 59 ? `${pad(h)}:${pad(minute)}` : null
      return null
    }
    if (meridiem === 'am' && h === 12) h = 0
    if (meridiem === 'pm' && h < 12) h += 12
  }
  if (h > 23 || minute > 59) return null
  return `${pad(h)}:${pad(minute)}`
}

/**
 * 解析使用者輸入的時間，回傳 HH:mm；空白回傳 ''；看不懂回傳 null。
 * 接受：09:30、9:30、9.30、930、0930、9、14、9點、9點半、9點30分、9時30分、全形數字，
 * 以及「下午 3 點」「3pm」這類上午／下午寫法（換算成 24 小時制）。
 */
export function parseTimeInput(raw: string): string | null {
  let text = raw.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
  if (!text) return ''

  let meridiem: 'am' | 'pm' | null = null
  const prefix = AM.exec(text) ?? PM.exec(text)
  if (prefix) {
    meridiem = AM.test(prefix[0]) ? 'am' : 'pm'
    text = text.slice(prefix[0].length)
  } else {
    const suffix = AM_SUFFIX.exec(text) ?? PM_SUFFIX.exec(text)
    if (suffix) {
      meridiem = AM_SUFFIX.test(suffix[0]) ? 'am' : 'pm'
      text = text.slice(0, -suffix[0].length)
    }
  }
  if (!text) return null

  // 9:30、09:30、9.30（冒號後一定兩位數，避免把打到一半的 9:5 當成 09:05）
  let match = /^(\d{1,2})[:.](\d{2})$/.exec(text)
  if (match) return clock(Number(match[1]), Number(match[2]), meridiem)

  // 9點、9點半、9點30、9點5分、9時30分
  match = /^(\d{1,2})[點点時时](半|(\d{1,2})分?)?$/.exec(text)
  if (match) {
    const minute = match[2] === '半' ? 30 : match[3] ? Number(match[3]) : 0
    return clock(Number(match[1]), minute, meridiem)
  }

  // 只有數字：9、14 是整點；930 是 9:30；0930、1430 是時與分
  match = /^\d{1,4}$/.exec(text)
  if (match) {
    if (text.length <= 2) return clock(Number(text), 0, meridiem)
    const hourDigits = text.length - 2
    return clock(Number(text.slice(0, hourDigits)), Number(text.slice(hourDigits)), meridiem)
  }
  return null
}

/**
 * 打字途中選單要捲到哪裡：exact 表示這就是確定後的時間，可以標示該格。
 * 三位數且前兩位是合理的小時（例如打 1430 打到 143）時，先捲到 14:30 附近，不跳到 01:43。
 */
export function typingTarget(raw: string): { time: string; exact: boolean } | null {
  const text = raw.normalize('NFKC').replace(/\s+/g, '')
  if (/^\d{3}$/.test(text) && Number(text.slice(0, 2)) <= 23) return { time: `${text.slice(0, 2)}:${text[2]}0`, exact: false }
  const parsed = parseTimeInput(raw)
  return parsed ? { time: parsed, exact: true } : null
}
