/* 聯絡交通頁的交通文字：後台只存一段文字，這裡拆成畫面需要的部分；拆不出來時保留原文 */

export interface Transit {
  /** 出站與走法，例如「景美站3號出口，步行約10分鐘」 */
  route: string
  /** 路線名稱，例如「松山新店線（綠線）」；原文沒有寫路線時為 null */
  line: string | null
}

/** 「捷運松山新店線（綠線）景美站3號出口，步行約10分鐘」→ 路線與走法分開；格式不同時整段當作走法 */
export function splitTransit(text: string): Transit {
  const trimmed = text.trim()
  const match = /^(?:搭乘?)?(?:捷運)?([^，,。、站]*?線(?:（[^）]*）|\([^)]*\))?)\s*([^，,。、]*站[\s\S]*)$/.exec(trimmed)
  return match ? { line: match[1], route: match[2] } : { line: null, route: trimmed }
}

/**
 * 停車文字裡的門牌（例如「景福街168巷2號」）→ Google 地圖導航連結；沒有門牌（例如「附近有停車場」）回傳 null。
 * 門牌沒寫縣市時補上本宮的縣市區，避免導到其他縣市的同名路。
 */
export function parkingDirectionsUrl(text: string, city: string): string | null {
  const match = /(?:^|[\s：:，,。、；;（(])(?:\d{3,6}\s*)?([^\s：:，,。、；;（(\d][^\s：:，,。、；;（(]*?(?:路|街|道|巷|弄)[^\s：:，,。、；;（(]*?\d+號)/.exec(text)
  if (!match) return null
  const address = match[1]
  const destination = /^..[市縣]/.test(address) ? address : `${city}${address}`
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
}
