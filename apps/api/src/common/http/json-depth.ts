import type { IncomingMessage, ServerResponse } from 'node:http'

// JSON body 的巢狀層數上限。最深的合法內容是長文（Tiptap，最多 12 層節點，約 30～50 層 JSON），
// 上限留足空間；超過就在解析前拒絕，避免深層巢狀在驗證（遞迴處理）時耗盡呼叫堆疊而變成 500
export const MAX_JSON_DEPTH = 128

// body-parser 的 verify 丟出的錯誤會沿用 status 與 type，由 exception-mapper 對應成 400 BAD_REQUEST
export const JSON_TOO_DEEP_TYPE = 'entity.too.deep'

export class JsonTooDeepError extends Error {
  readonly status = 400
  readonly type = JSON_TOO_DEEP_TYPE

  constructor(maxDepth: number) {
    super(`JSON 巢狀超過 ${maxDepth} 層`)
    this.name = 'JsonTooDeepError'
  }
}

const QUOTE = 0x22
const BACKSLASH = 0x5c
const OPEN_BRACE = 0x7b
const OPEN_BRACKET = 0x5b
const CLOSE_BRACE = 0x7d
const CLOSE_BRACKET = 0x5d

// 逐位元組掃描原始 JSON 的最大巢狀層數（略過字串內容）；不遞迴，輸入再深也不會爆堆疊。
// UTF-8 多位元組字元的每個位元組都 ≥ 0x80，不會被誤認成括號或引號
export function exceedsJsonDepth(buffer: Uint8Array, maxDepth: number = MAX_JSON_DEPTH): boolean {
  let depth = 0
  let inString = false
  let escaped = false
  for (const byte of buffer) {
    if (inString) {
      if (escaped) escaped = false
      else if (byte === BACKSLASH) escaped = true
      else if (byte === QUOTE) inString = false
      continue
    }
    if (byte === QUOTE) {
      inString = true
    } else if (byte === OPEN_BRACE || byte === OPEN_BRACKET) {
      depth += 1
      if (depth > maxDepth) return true
    } else if (byte === CLOSE_BRACE || byte === CLOSE_BRACKET) {
      depth -= 1
    }
  }
  return false
}

// 給 body-parser 的 verify 選項使用
export function verifyJsonDepth(_req: IncomingMessage, _res: ServerResponse, buffer: Buffer): void {
  if (exceedsJsonDepth(buffer)) throw new JsonTooDeepError(MAX_JSON_DEPTH)
}
