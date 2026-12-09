// 讀取 supertest 回應 body（型別為 any）的小工具，以 unknown 逐層檢查，不使用型別斷言

export function readPath(value: unknown, ...keys: string[]): unknown {
  let current: unknown = value
  for (const key of keys) {
    if (typeof current !== 'object' || current === null) return undefined
    current = Reflect.get(current, key)
  }
  return current
}

export function readString(value: unknown, ...keys: string[]): string {
  const result = readPath(value, ...keys)
  if (typeof result !== 'string') {
    throw new Error(`預期 ${keys.join('.')} 為字串，實際為：${JSON.stringify(result)}`)
  }
  return result
}

// 取出錯誤回應的 code，例如 expect(errorCode(response.body)).toBe('FORBIDDEN')
export function errorCode(body: unknown): unknown {
  return readPath(body, 'error', 'code')
}
