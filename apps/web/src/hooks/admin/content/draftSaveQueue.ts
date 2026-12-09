/*
 * 草稿的單一寫入佇列：
 * - 同一時間最多一個儲存請求；請求進行中又有新輸入時，等這次完成後以「最新內容＋最新 version」再送；
 * - 較舊的回應只能把 version 往前推，不能改寫畫面上的輸入（佇列不回寫內容），也不能讓 version 倒退；
 * - 衝突（EDIT_CONFLICT）後停止自動寫入，保留本機內容，等使用者選擇重新載入或以本機內容為準；
 * - 失敗（網路、驗證）保留內容，下一次輸入或「重試」再送；
 * - reset（重新載入、工作流程操作後）會讓進行中的請求結果失效（epoch）。
 * 這裡不含計時器；debounce 由 useDraftAutosave 處理，方便單元測試。
 */

export interface DraftSaveRequest<P> {
  payload: P
  expectedVersion: number
  /** 明確儲存：建立版本 checkpoint；autosave 只更新工作草稿 */
  checkpoint: boolean
}

export interface DraftSaveResult {
  /** 伺服器儲存後的草稿 version */
  version: number
  /** 伺服器記錄的儲存時間（ISO）；沒有時用本機時間 */
  savedAt?: string
}

export type DraftQueueStatus = 'idle' | 'dirty' | 'saving' | 'failed' | 'conflict'

export interface DraftQueueSnapshot {
  status: DraftQueueStatus
  /** 目前已知的伺服器草稿 version（下一次儲存的 expectedVersion） */
  version: number
  /** 有尚未成功寫入伺服器的輸入 */
  hasUnsavedChanges: boolean
  lastSavedAt: string | null
  /** 最後一次失敗或衝突的錯誤 */
  error: unknown
}

export type FlushOutcome = 'saved' | 'failed' | 'conflict' | 'reset'

interface Waiter {
  targetSeq: number
  checkpoint: boolean
  resolve: (outcome: FlushOutcome) => void
}

export interface DraftSaveQueueOptions<P> {
  version: number
  payload: P
  save: (request: DraftSaveRequest<P>) => Promise<DraftSaveResult>
  isConflict: (error: unknown) => boolean
  /** 取得目前時間（測試可替換） */
  now?: () => Date
}

export class DraftSaveQueue<P> {
  private current: P
  private version: number
  /** 每次輸入遞增 */
  private latestSeq = 0
  /** 最後一次成功寫入的輸入序號 */
  private savedSeq = 0
  private status: DraftQueueStatus = 'idle'
  private error: unknown = null
  private lastSavedAt: string | null = null
  private inFlight: { seq: number; checkpoint: boolean; epoch: number } | null = null
  private epoch = 0
  /** 請求進行中被要求再送一次（debounce 到期或 flush） */
  private rerun = false
  /** 下一次送出要建立 checkpoint */
  private checkpointRequested = false
  private waiters: Waiter[] = []
  private listeners = new Set<() => void>()
  private snapshot: DraftQueueSnapshot
  private save: DraftSaveQueueOptions<P>['save']
  private readonly isConflict: DraftSaveQueueOptions<P>['isConflict']
  private readonly now: () => Date

  constructor(options: DraftSaveQueueOptions<P>) {
    this.current = options.payload
    this.version = options.version
    this.save = options.save
    this.isConflict = options.isConflict
    this.now = options.now ?? (() => new Date())
    this.snapshot = this.buildSnapshot()
  }

  /* ---------- 訂閱（給 useSyncExternalStore） ---------- */

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): DraftQueueSnapshot => this.snapshot

  /** 更換實際送出請求的函式（React 重新渲染後取得的最新版本） */
  setSave(save: DraftSaveQueueOptions<P>['save']): void {
    this.save = save
  }

  /** 目前最新的本機內容（含尚未儲存的輸入） */
  getPayload(): P {
    return this.current
  }

  /** 目前已知的伺服器草稿 version */
  getVersion(): number {
    return this.version
  }

  private buildSnapshot(): DraftQueueSnapshot {
    return {
      status: this.status,
      version: this.version,
      hasUnsavedChanges: this.latestSeq !== this.savedSeq,
      lastSavedAt: this.lastSavedAt,
      error: this.error,
    }
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot()
    for (const listener of this.listeners) listener()
  }

  /* ---------- 操作 ---------- */

  /** 使用者輸入：記下最新內容，等待 debounce 後呼叫 run() */
  edit(payload: P): void {
    this.current = payload
    this.latestSeq += 1
    if (this.status === 'idle' || this.status === 'failed') this.status = 'dirty'
    this.emit()
  }

  /** 送出目前內容（debounce 到期時呼叫）；衝突中不送 */
  run(): void {
    if (this.status === 'conflict') return
    if (this.inFlight) {
      this.rerun = true
      return
    }
    const needsSave = this.latestSeq !== this.savedSeq || this.checkpointRequested
    if (!needsSave) {
      this.resolveWaiters(this.savedSeq, false)
      return
    }
    const request = { seq: this.latestSeq, checkpoint: this.checkpointRequested, epoch: this.epoch }
    this.checkpointRequested = false
    this.inFlight = request
    this.rerun = false
    this.status = 'saving'
    this.error = null
    this.emit()

    this.save({ payload: this.current, expectedVersion: this.version, checkpoint: request.checkpoint }).then(
      (result) => this.handleSuccess(request, result),
      (error: unknown) => this.handleFailure(request, error),
    )
  }

  /**
   * 立即儲存並等待結果：涵蓋呼叫當下為止的所有輸入。
   * checkpoint=true 時即使沒有新輸入也會送出一次（明確儲存建立版本）。
   */
  flush(options: { checkpoint?: boolean } = {}): Promise<FlushOutcome> {
    if (this.status === 'conflict') return Promise.resolve('conflict')
    const checkpoint = options.checkpoint ?? false
    if (!checkpoint && this.latestSeq === this.savedSeq && !this.inFlight) return Promise.resolve('saved')
    if (checkpoint) this.checkpointRequested = true
    const promise = new Promise<FlushOutcome>((resolve) => {
      this.waiters.push({ targetSeq: this.latestSeq, checkpoint, resolve })
    })
    this.run()
    return promise
  }

  /** 失敗後重試 */
  retry(): void {
    if (this.status !== 'failed') return
    this.run()
  }

  /**
   * 以伺服器資料重新開始（重新載入、發布等操作改變了 version）：
   * 捨棄本機未存內容，進行中的請求結果不再採用。
   */
  reset(version: number, payload: P): void {
    this.epoch += 1
    this.current = payload
    this.version = version
    this.latestSeq = 0
    this.savedSeq = 0
    this.inFlight = null
    this.rerun = false
    this.checkpointRequested = false
    this.status = 'idle'
    this.error = null
    this.resolveAll('reset')
    this.emit()
  }

  /** 只更新 version（例如送審、發布成功後伺服器遞增 version），保留本機內容 */
  rebase(version: number): void {
    if (version <= this.version) return
    this.version = version
    this.emit()
  }

  /** 送審、發布等操作回報版本衝突：同樣停止自動寫入，等待使用者處理 */
  markConflict(error: unknown): void {
    if (this.inFlight) return
    this.status = 'conflict'
    this.error = error
    this.resolveAll('conflict')
    this.emit()
  }

  /**
   * 衝突時使用者選擇「以我的內容為準」：改以伺服器最新 version 為基準，重新送出本機內容。
   * 這是使用者明確決定的覆寫，不是無聲覆蓋。
   */
  overwriteWithLocal(serverVersion: number): Promise<FlushOutcome> {
    if (this.status !== 'conflict') return Promise.resolve('saved')
    this.version = serverVersion
    this.status = 'dirty'
    this.error = null
    // 確保至少送出一次
    if (this.latestSeq === this.savedSeq) this.latestSeq += 1
    this.emit()
    return this.flush({ checkpoint: true })
  }

  /* ---------- 結果處理 ---------- */

  private handleSuccess(request: { seq: number; checkpoint: boolean; epoch: number }, result: DraftSaveResult): void {
    if (request.epoch !== this.epoch) return
    this.inFlight = null
    // 回應只推進 version，不倒退
    if (result.version > this.version) this.version = result.version
    this.savedSeq = Math.max(this.savedSeq, request.seq)
    this.lastSavedAt = result.savedAt ?? this.now().toISOString()
    this.error = null
    this.status = this.latestSeq !== this.savedSeq ? 'dirty' : 'idle'
    this.resolveWaiters(request.seq, request.checkpoint)
    this.emit()
    // 進行中又有輸入或有人等待：接著送最新內容
    if (this.rerun || this.waiters.length > 0) this.run()
  }

  private handleFailure(request: { seq: number; epoch: number }, error: unknown): void {
    if (request.epoch !== this.epoch) return
    this.inFlight = null
    this.rerun = false
    this.error = error
    this.status = this.isConflict(error) ? 'conflict' : 'failed'
    this.resolveAll(this.status === 'conflict' ? 'conflict' : 'failed')
    this.emit()
  }

  private resolveWaiters(savedSeq: number, checkpointSaved: boolean): void {
    const remaining: Waiter[] = []
    for (const waiter of this.waiters) {
      if (waiter.targetSeq <= savedSeq && (!waiter.checkpoint || checkpointSaved)) waiter.resolve('saved')
      else remaining.push(waiter)
    }
    this.waiters = remaining
    // 仍有等待 checkpoint 的呼叫者：下一次送出要建立 checkpoint
    if (remaining.some((waiter) => waiter.checkpoint)) this.checkpointRequested = true
  }

  private resolveAll(outcome: FlushOutcome): void {
    const waiters = this.waiters
    this.waiters = []
    for (const waiter of waiters) waiter.resolve(outcome)
  }
}
