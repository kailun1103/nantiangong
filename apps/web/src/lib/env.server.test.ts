import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAppOrigin, getInternalApiOrigin } from './env.server'

/*
 * 伺服器端網址設定：canonical、sitemap 用的對外網址與 SSR 呼叫 API 的內部位址。
 * 只接受單純的 origin，設定錯誤時立即報錯，不讓網站帶著錯的網址運作。
 */

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('getAppOrigin／getInternalApiOrigin', () => {
  it('回傳 origin（結尾的 / 可有可無）', () => {
    vi.stubEnv('APP_ORIGIN', 'https://temple.example/')
    vi.stubEnv('INTERNAL_API_ORIGIN', 'http://127.0.0.1:3000')
    expect(getAppOrigin()).toBe('https://temple.example')
    expect(getInternalApiOrigin()).toBe('http://127.0.0.1:3000')
  })

  it('未設定時報錯並指出變數名稱', () => {
    vi.stubEnv('APP_ORIGIN', '')
    expect(() => getAppOrigin()).toThrow('APP_ORIGIN')
  })

  it('不是網址時報錯', () => {
    vi.stubEnv('INTERNAL_API_ORIGIN', 'not a url')
    expect(() => getInternalApiOrigin()).toThrow('不是有效網址')
  })

  it('含路徑、查詢字串或 #，或少了 http(s)://，都不接受', () => {
    for (const bad of ['https://temple.example/zh', 'https://temple.example/?a=1', 'https://temple.example/#top', 'localhost:3000']) {
      vi.stubEnv('APP_ORIGIN', bad)
      expect(() => getAppOrigin()).toThrow('只能設定 origin')
    }
  })
})
