import { sha256Hex } from '../../common/security/tokens'

// 已驗證、正規化後的申請內容；request_hash 只依此計算
export interface NormalizedAppointmentRequest {
  serviceId: string
  slotId: string
  // 從 slotId 起連續占用的時段數（至少 1）
  slotCount: number
  participantName: string
  phone: string
  lineId: string | null
  note: string | null
}

const HASH_VERSION = 'appointment-request:v1'

// 正規化：id 轉小寫；文字去除前後空白並做 Unicode NFC；空字串視為 null
export function normalizeRequestText(value: string): string {
  return value.trim().normalize('NFC')
}

export function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const normalized = normalizeRequestText(value)
  return normalized === '' ? null : normalized
}

// 以固定欄位順序的 JSON 陣列計算，避免物件鍵順序影響結果。
// 時段數只在大於 1 時加在最後，單一時段的申請與加入多時段前算出的 hash 相同（既有 key 重送不受影響）
export function computeRequestHash(request: NormalizedAppointmentRequest): string {
  const canonical = JSON.stringify([
    HASH_VERSION,
    request.serviceId.toLowerCase(),
    request.slotId.toLowerCase(),
    request.participantName,
    request.phone,
    request.lineId,
    request.note,
    ...(request.slotCount > 1 ? [request.slotCount] : []),
  ])
  return sha256Hex(canonical)
}
