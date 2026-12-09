import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { APIRequestContext, APIResponse } from '@playwright/test'
import { apiUrl, sendMutation, type MutationOptions } from './auth.ts'
import { getE2EEnvironment } from './env.ts'

/*
 * API 回應讀取與端點查詢。
 * - 回應格式：單筆 { data }、列表 { data, meta }、錯誤 { error: { code, message, fieldErrors } }。
 * - 端點一律由 packages/contracts/openapi.json 查出（endpoint()），測試不自行假設路徑；
 *   contracts 還沒有該端點時直接拋出清楚的錯誤，而不是打到 404 才失敗。
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export async function readJson(response: APIResponse): Promise<unknown> {
  const text = await response.text()
  if (text === '') return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new Error(`回應不是 JSON（${response.status()} ${response.url()}）：${text.slice(0, 300)}`)
  }
}

/** 以點分隔路徑讀取巢狀值，例：readPath(body, 'data.items.0.id') */
export function readPath(value: unknown, dottedPath: string): unknown {
  let current = value
  for (const key of dottedPath.split('.')) {
    if (Array.isArray(current) && /^\d+$/.test(key)) {
      current = current[Number(key)]
    } else if (isRecord(current) && key in current) {
      current = current[key]
    } else {
      return undefined
    }
  }
  return current
}

export function readString(value: unknown, dottedPath: string): string {
  const found = readPath(value, dottedPath)
  if (typeof found !== 'string') throw new Error(`回應的 ${dottedPath} 不是字串：${JSON.stringify(value).slice(0, 500)}`)
  return found
}

export function readNumber(value: unknown, dottedPath: string): number {
  const found = readPath(value, dottedPath)
  if (typeof found !== 'number') throw new Error(`回應的 ${dottedPath} 不是數字：${JSON.stringify(value).slice(0, 500)}`)
  return found
}

/** 錯誤回應的 error.code */
export function errorCode(body: unknown): string | undefined {
  const code = readPath(body, 'error.code')
  return typeof code === 'string' ? code : undefined
}

/** 回應必須成功（2xx），否則拋出含狀態碼與內文的錯誤；回傳解析後的 JSON */
export async function expectOk(response: APIResponse, label: string): Promise<unknown> {
  if (!response.ok()) {
    throw new Error(`${label} 失敗：${response.status()} ${(await response.text()).slice(0, 800)}`)
  }
  return readJson(response)
}

export async function getJson(request: APIRequestContext, pathname: string): Promise<{ status: number; body: unknown }> {
  const response = await request.get(apiUrl(pathname), { headers: { Accept: 'application/json' } })
  return { status: response.status(), body: await readJson(response) }
}

// ── 端點查詢（packages/contracts/openapi.json） ─────────────────

type OpenApiPaths = Record<string, Record<string, unknown>>

let cachedPaths: OpenApiPaths | undefined

function contractPaths(): OpenApiPaths {
  if (cachedPaths) return cachedPaths
  const file = path.join(getE2EEnvironment().repoRoot, 'packages', 'contracts', 'openapi.json')
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const paths = readPath(parsed, 'paths')
  if (!isRecord(paths)) throw new Error(`${file} 沒有 paths`)
  const result: OpenApiPaths = {}
  for (const [key, value] of Object.entries(paths)) {
    if (isRecord(value)) result[key] = value
  }
  cachedPaths = result
  return result
}

/** 把 {任意名稱} 參數統一成 {}，比對時不受參數命名影響 */
function shapeOf(template: string): string {
  return template.replace(/\{[^}]+\}/g, '{}')
}

export interface ResolvedEndpoint {
  method: HttpMethod
  path: string
}

/**
 * 從 contracts 找出端點並代入參數。
 * candidates 列出可接受的 [method, 路徑樣板]（參數名稱不拘），依序找第一個存在於 contracts 者；
 * params 依路徑中參數出現順序代入（會做 URL 編碼）。
 */
export function resolveEndpoint(candidates: ReadonlyArray<readonly [HttpMethod, string]>, ...params: string[]): ResolvedEndpoint {
  const paths = contractPaths()
  for (const [method, template] of candidates) {
    const shape = shapeOf(template)
    const wanted = method.toLowerCase()
    const match = Object.keys(paths).find((key) => shapeOf(key) === shape && wanted in (paths[key] ?? {}))
    if (match === undefined) continue
    let index = 0
    const filled = match.replace(/\{[^}]+\}/g, () => {
      const value = params[index++]
      if (value === undefined) throw new Error(`端點 ${method} ${match} 缺少第 ${index} 個參數`)
      return encodeURIComponent(value)
    })
    return { method, path: filled }
  }
  throw new Error(
    `contracts（packages/contracts/openapi.json）找不到端點：${candidates.map(([method, template]) => `${method} ${template}`).join('、')}。` +
      '負責的 API 模組完成並執行 npm run contracts:generate 後才能執行此測試。',
  )
}

/** 單一 method 的簡寫，回傳代入參數後的路徑。例：endpoint('GET', ['/api/v1/slots']) */
export function endpoint(method: HttpMethod, templates: readonly string[], ...params: string[]): string {
  return resolveEndpoint(
    templates.map((template) => [method, template] as const),
    ...params,
  ).path
}

/** 呼叫 resolveEndpoint 的結果；變更請求自動帶 CSRF 與 Origin */
export function callEndpoint(
  request: APIRequestContext,
  target: ResolvedEndpoint,
  data?: unknown,
  options?: MutationOptions,
): Promise<APIResponse> {
  if (target.method === 'GET') return request.get(apiUrl(target.path), { headers: { Accept: 'application/json' } })
  return sendMutation(request, target.method, target.path, data, options)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
