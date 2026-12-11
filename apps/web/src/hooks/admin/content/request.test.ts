import { describe, expect, it } from 'vitest'
import { InvalidResponseError, NetworkError } from '../../../lib/api/errors'
import { ContentApiError } from './errors'
import { contentCall, contentCallEmpty } from './request'

/* 內容 API 呼叫：成功時取資料或接受空回應（204），失敗時保留內容端點的附加欄位 */

const noContent = () => Promise.resolve({ data: undefined, response: new Response(null, { status: 204 }) })

describe('contentCallEmpty', () => {
  it('204 沒有內容視為成功', async () => {
    await expect(contentCallEmpty(noContent())).resolves.toBeUndefined()
  })

  it('409 CONTENT_IN_USE 丟出 ContentApiError，保留引用來源', async () => {
    const reference = { entryId: 'e-1', kind: 'EVENT', title: '春季法會', fieldPath: 'relatedServiceIds.0', label: '相關服務（法會活動：春季法會）' }
    const call = Promise.resolve({
      error: { error: { code: 'CONTENT_IN_USE', message: '仍被引用', fieldErrors: {}, requestId: 'r1', references: [reference] } },
      response: new Response(null, { status: 409 }),
    })
    const error: unknown = await contentCallEmpty(call).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ContentApiError)
    expect(error).toMatchObject({ status: 409, code: 'CONTENT_IN_USE', message: '仍被引用', references: [reference] })
  })

  it('連線失敗轉成 NetworkError', async () => {
    await expect(contentCallEmpty(Promise.reject(new TypeError('fetch failed')))).rejects.toBeInstanceOf(NetworkError)
  })
})

describe('contentCall', () => {
  it('需要內容的端點收到空回應視為契約錯誤', async () => {
    await expect(contentCall(noContent())).rejects.toBeInstanceOf(InvalidResponseError)
  })
})
