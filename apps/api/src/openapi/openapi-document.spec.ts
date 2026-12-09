import type { OpenAPIObject } from '@nestjs/swagger'
import { describe, expect, it } from 'vitest'
import { normalizeOpenApiDocument } from './openapi-document'

const BASE: OpenAPIObject = {
  openapi: '3.0.0',
  info: { title: 't', version: '1' },
  paths: {
    '/b': { get: { responses: { '200': { description: 'ok' } } } },
    '/a': {
      post: {
        responses: { '201': { description: 'created' }, default: { description: 'custom' } },
      },
    },
  },
  tags: [{ name: 'z' }, { name: 'a' }],
  components: { schemas: { Zeta: { type: 'object' }, Alpha: { type: 'object' } } },
}

describe('normalizeOpenApiDocument', () => {
  it('依名稱排序 paths、schemas、tags，輸出穩定', () => {
    const result = normalizeOpenApiDocument(BASE)
    expect(Object.keys(result.paths)).toEqual(['/a', '/b'])
    expect(Object.keys(result.components?.schemas ?? {})).toEqual(['Alpha', 'FieldErrors', 'Zeta'])
    expect(result.tags?.map((tag) => tag.name)).toEqual(['a', 'z'])
    expect(JSON.stringify(normalizeOpenApiDocument(BASE))).toBe(JSON.stringify(result))
  })

  it('每個操作補上 default 錯誤回應，不覆寫既有的 default', () => {
    const result = normalizeOpenApiDocument(BASE)
    expect(result.paths['/b'].get?.responses.default).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponseDto' } } },
    })
    expect(result.paths['/a'].post?.responses.default).toEqual({ description: 'custom' })
  })
})
