import { randomInt } from 'node:crypto'
import { toTaipeiDateString } from '../../common/time/taipei-time'

// 申請編號：NT + 台北申請日 YYMMDD + '-' + 5 碼（排除 0／1／I／L／O 等易混淆字元）
// 例：NT261210-7K3QM。編號只供辨識，不授予查閱或修改權限
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const RANDOM_LENGTH = 5

export function generateAppointmentReference(now: Date): string {
  const date = toTaipeiDateString(now).replaceAll('-', '').slice(2)
  let suffix = ''
  for (let index = 0; index < RANDOM_LENGTH; index += 1) suffix += ALPHABET[randomInt(ALPHABET.length)]
  return `NT${date}-${suffix}`
}
