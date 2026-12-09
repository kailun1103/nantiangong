import { setTimeout as delay } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { Semaphore } from './semaphore'

describe('Semaphore', () => {
  it('同時執行數不超過上限，失敗也會釋放名額', async () => {
    const limiter = new Semaphore(2)
    let running = 0
    let peak = 0
    const task = async (fail: boolean): Promise<string> => {
      running += 1
      peak = Math.max(peak, running)
      await delay(10)
      running -= 1
      if (fail) throw new Error('boom')
      return 'ok'
    }
    const results = await Promise.allSettled([true, false, false, true, false].map((fail) => limiter.run(() => task(fail))))
    expect(peak).toBe(2)
    expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled', 'fulfilled', 'rejected', 'fulfilled'])
    expect(limiter.running).toBe(0)
    expect(limiter.queued).toBe(0)
  })

  it('上限必須是正整數', () => {
    expect(() => new Semaphore(0)).toThrow()
  })
})
