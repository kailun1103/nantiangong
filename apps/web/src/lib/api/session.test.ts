import { describe, expect, it } from 'vitest'
import { notifySessionEnded, onSessionEnded, type SessionEndReason } from './session'

/* 登入結束的通知：登入閘門訂閱，收到 expired（401）或 logout（主動登出）後停止查詢並導向登入頁 */

describe('onSessionEnded／notifySessionEnded', () => {
  it('所有訂閱者都收到原因', () => {
    const first: SessionEndReason[] = []
    const second: SessionEndReason[] = []
    const stopFirst = onSessionEnded((reason) => first.push(reason))
    const stopSecond = onSessionEnded((reason) => second.push(reason))

    notifySessionEnded('expired')
    notifySessionEnded('logout')

    expect(first).toEqual(['expired', 'logout'])
    expect(second).toEqual(['expired', 'logout'])
    stopFirst()
    stopSecond()
  })

  it('取消訂閱後不再收到通知（閘門卸載後不會留下監聽者）', () => {
    const received: SessionEndReason[] = []
    const stop = onSessionEnded((reason) => received.push(reason))
    stop()
    notifySessionEnded('expired')
    expect(received).toEqual([])
  })
})
