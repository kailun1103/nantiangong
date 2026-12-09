/**
 * 送出失敗後把焦點移到第一個錯誤欄位（依畫面順序），並捲到畫面中央。
 * 需在錯誤狀態渲染後呼叫，例如 requestAnimationFrame(() => focusFirstError(formRef.current))。
 * 停用的欄位（例如額滿而不能選的時段選項）無法取得焦點，略過找下一個。
 * 回傳是否找到錯誤欄位。
 */
export function focusFirstError(container: HTMLElement | null): boolean {
  const target = container?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')
  if (!target) return false
  target.focus({ preventScroll: true })
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  target.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' })
  return true
}

/**
 * API 回傳欄位錯誤後使用：送出中欄位通常是停用的，錯誤訊息與解除停用可能晚一兩個畫面才渲染，
 * 只等一個 requestAnimationFrame 時焦點常落空（停用的欄位無法聚焦）。這裡逐格重試，最多約半秒。
 */
export function focusFirstErrorSoon(getContainer: () => HTMLElement | null, maxFrames = 30): void {
  let frames = 0
  const attempt = () => {
    if (focusFirstError(getContainer())) return
    frames += 1
    if (frames < maxFrames) requestAnimationFrame(attempt)
  }
  requestAnimationFrame(attempt)
}

/**
 * 送出失敗但沒有欄位錯誤時使用（例如帳密錯誤、連線失敗）：送出中按鈕與欄位停用，焦點會掉到 body，
 * 等目標恢復可操作後把焦點移過去，讓鍵盤與螢幕報讀使用者能直接重試。
 * 使用者已自行把焦點移到別處時不打擾。
 */
export function focusWhenReady(getTarget: () => HTMLElement | null | undefined, maxFrames = 30): void {
  let frames = 0
  const attempt = () => {
    const active = document.activeElement
    const focusLost = !active || active === document.body || active.matches(':disabled')
    if (!focusLost) return
    const target = getTarget()
    if (target && target.isConnected && !target.matches(':disabled')) {
      target.focus()
      return
    }
    frames += 1
    if (frames < maxFrames) requestAnimationFrame(attempt)
  }
  requestAnimationFrame(attempt)
}
