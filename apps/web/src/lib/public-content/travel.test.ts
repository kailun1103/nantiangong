import { describe, expect, it } from 'vitest'
import { parkingDirectionsUrl, splitTransit } from './travel'

describe('splitTransit：捷運文字拆成路線與走法', () => {
  it.each([
    ['捷運松山新店線（綠線）景美站3號出口，步行約10分鐘', '松山新店線（綠線）', '景美站3號出口，步行約10分鐘'],
    ['搭捷運環狀線大坪林站，步行5分鐘', '環狀線', '大坪林站，步行5分鐘'],
    ['  綠線景美站3號出口  ', '綠線', '景美站3號出口'],
  ])('%s', (text, line, route) => {
    expect(splitTransit(text)).toEqual({ line, route })
  })

  it.each(['景美站3號出口，步行約10分鐘', '捷運景美站步行約10分鐘', '搭公車到景福街口，轉乘環狀線', '詳情請來電'])('沒有「路線＋站名」時保留原文：%s', (text) => {
    expect(splitTransit(text)).toEqual({ line: null, route: text })
  })
})

describe('parkingDirectionsUrl：停車文字含門牌時提供導航', () => {
  const city = '台北市文山區'
  const destination = (text: string) => {
    const url = parkingDirectionsUrl(text, city)
    return url && new URL(url).searchParams.get('destination')
  }

  it.each([
    ['景福街168巷2號收費停車場', '台北市文山區景福街168巷2號'],
    ['收費停車場：景福街168巷2號', '台北市文山區景福街168巷2號'],
    ['116臺北市文山區景慶里景福街168巷2號', '臺北市文山區景慶里景福街168巷2號'],
    ['新北市新店區北新路一段1號，每小時40元', '新北市新店區北新路一段1號'],
    ['市民大道三段100號', '台北市文山區市民大道三段100號'],
  ])('%s → %s', (text, expected) => {
    expect(destination(text)).toBe(expected)
  })

  it.each(['附近有收費停車場', '請停2號停車格', '景福街路邊停車格'])('沒有門牌不提供連結：%s', (text) => {
    expect(parkingDirectionsUrl(text, city)).toBeNull()
  })
})
