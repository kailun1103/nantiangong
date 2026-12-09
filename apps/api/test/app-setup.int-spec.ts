import { randomUUID } from 'node:crypto'
import { Logger } from '@nestjs/common'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createTestApp, errorCode, readPath, type TestApp } from './helpers'
import { MediaProbeController, ProbeController } from './support/probe.controllers'

describe('共用 HTTP 設定', () => {
  let testApp: TestApp
  let origin: string

  beforeAll(async () => {
    testApp = await createTestApp({ controllers: [ProbeController, MediaProbeController] })
    origin = testApp.config.http.appOrigin
  })

  afterAll(async () => {
    await testApp.close()
  })

  it('health：live 與 ready（資料庫可用）', async () => {
    const live = await testApp.http().get('/api/v1/health/live').expect(200)
    expect(live.body).toEqual({ data: { status: 'ok' } })
    const ready = await testApp.http().get('/api/v1/health/ready').expect(200)
    expect(ready.body).toEqual({ data: { status: 'ok', database: 'ok' } })
  })

  it('X-Request-Id：沿用合法的傳入值，否則產生新的', async () => {
    const passed = await testApp.http().get('/api/v1/health/live').set('X-Request-Id', 'proxy-123').expect(200)
    expect(passed.headers['x-request-id']).toBe('proxy-123')
    const generated = await testApp.http().get('/api/v1/health/live').set('X-Request-Id', 'bad id with spaces').expect(200)
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('API 回應不快取', async () => {
    const response = await testApp.http().get('/api/v1/health/live').expect(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['x-content-type-options']).toBe('nosniff')
  })

  it('未知路由回 404 統一錯誤格式', async () => {
    const response = await testApp.http().get('/api/v1/does-not-exist').set('X-Request-Id', 'req-404').expect(404)
    expect(response.body).toEqual({
      error: { code: 'NOT_FOUND', message: '找不到指定的資料', fieldErrors: {}, requestId: 'req-404' },
    })
  })

  it('全域前綴 /api/v1；GET /media/* 不加前綴', async () => {
    const media = await testApp.http().get('/media/abc/thumb').expect(200)
    expect(media.body).toEqual({ id: 'abc', variant: 'thumb' })
    await testApp.http().get('/api/v1/media/abc/thumb').expect(404)
    await testApp.http().get('/test-probe/boom').expect(404)
  })

  it('JSON 格式錯誤回 400 BAD_REQUEST', async () => {
    const response = await testApp
      .http()
      .post('/api/v1/test-probe/public')
      .set('Origin', origin)
      .set('Content-Type', 'application/json')
      .send('{"name":')
      .expect(400)
    expect(errorCode(response.body)).toBe('BAD_REQUEST')
  })

  it('深層巢狀 JSON 在解析前回 400 BAD_REQUEST，不會變成 500、也不寫 ERROR 紀錄（含公開端點）', async () => {
    const errors = vi.spyOn(Logger.prototype, 'error')
    const deepArray = `{"participantName":${'['.repeat(5000)}${']'.repeat(5000)},"phone":"0912345678"}`
    const appointment = await testApp
      .http()
      .post('/api/v1/appointments')
      .set('Origin', origin)
      .set('Idempotency-Key', randomUUID())
      .set('Content-Type', 'application/json')
      .send(deepArray)
      .expect(400)
    expect(errorCode(appointment.body)).toBe('BAD_REQUEST')
    expect(readPath(appointment.body, 'error', 'message')).toEqual(expect.stringContaining('巢狀'))

    const deepObject = `{"email":${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}}`
    const forgot = await testApp
      .http()
      .post('/api/v1/auth/forgot-password')
      .set('Origin', origin)
      .set('Content-Type', 'application/json')
      .send(deepObject)
      .expect(400)
    expect(errorCode(forgot.body)).toBe('BAD_REQUEST')
    expect(errors).not.toHaveBeenCalled()

    // 上限以內的一般巢狀照常進入欄位驗證
    const shallow = await testApp
      .http()
      .post('/api/v1/test-probe/public')
      .set('Origin', origin)
      .send({ name: '王小明', contact: { phone: [[['0912345678']]] } })
      .expect(400)
    expect(errorCode(shallow.body)).toBe('VALIDATION_ERROR')
  })

  it('驗證錯誤回巢狀 fieldErrors，未宣告欄位被拒', async () => {
    const response = await testApp
      .http()
      .post('/api/v1/test-probe/public')
      .set('Origin', origin)
      .send({ name: 1, contact: { phone: '1' }, role: 'SUPERVISOR' })
      .expect(400)
    expect(readPath(response.body, 'error')).toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: {
        name: ['請輸入姓名'],
        contact: { phone: ['電話至少 8 碼'] },
        role: ['不允許的欄位'],
      },
    })
  })

  it('未預期錯誤回 500，不帶出原始訊息', async () => {
    const response = await testApp.http().get('/api/v1/test-probe/boom').expect(500)
    expect(readPath(response.body, 'error', 'code')).toBe('INTERNAL_ERROR')
    expect(JSON.stringify(response.body)).not.toContain('SELECT')
    expect(JSON.stringify(response.body)).not.toContain('stack')
  })
})
