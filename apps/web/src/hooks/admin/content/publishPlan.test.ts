import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../lib/api/errors'
import type { EntryStatus } from '../../../components/admin/content/model/status'
import type { RawPublishIssue } from './errors'
import { initialPayload } from './api'
import {
  entryRefsOf,
  evaluatePlan,
  isPendingChange,
  itemKey,
  runPublishBatch,
  sortForPublish,
  type Evaluation,
  type PlanEntry,
  type RunItem,
  type RunProgress,
} from './publishPlan'

/*
 * 「發布變更」的純邏輯：
 * - 列入哪些項目（不含封存、下架中、沒有修改的）；
 * - 依引用關係排序（先多筆內容，再首頁、宮廟等單筆內容）；
 * - 同一批裡的引用：對象有勾選且本身可發布時視為一起發布，取消勾選或對象有問題時改為不能發布；
 * - 依序發布：失敗時繼續，引用失敗項目的略過，登入失效時整批停止。
 */

const BASE_STATUS: EntryStatus = { published: false, everPublished: false, archived: false, hasUnpublishedChanges: true, review: 'none' }

function status(patch: Partial<EntryStatus>): { status: EntryStatus } {
  return { status: { ...BASE_STATUS, ...patch } }
}

const SERVICE_ID = 'aaaaaaaa-0000-4000-8000-000000000001'
const PRIEST_ID = 'aaaaaaaa-0000-4000-8000-000000000002'
const DEITY_ID = 'aaaaaaaa-0000-4000-8000-000000000003'

function entry(patch: Partial<PlanEntry> & Pick<PlanEntry, 'apiKind'>, id = 'x'): PlanEntry {
  return {
    key: itemKey(patch.apiKind, id),
    title: '項目',
    published: false,
    category: null,
    refs: [],
    check: { state: 'done', issues: [], unchanged: false },
    ...patch,
  }
}

const service = (patch: Partial<PlanEntry> = {}) => entry({ apiKind: 'SERVICE', title: '平安燈', ...patch }, SERVICE_ID)
const priest = (patch: Partial<PlanEntry> = {}) => entry({ apiKind: 'PRIEST', title: '林道長', ...patch }, PRIEST_ID)
const deity = (patch: Partial<PlanEntry> = {}) => entry({ apiKind: 'DEITY', title: '玄天上帝', category: 'MAIN', ...patch }, DEITY_ID)

function done(issues: RawPublishIssue[]): PlanEntry['check'] {
  return { state: 'done', issues, unchanged: false }
}

/** 首頁：精選服務引用平安燈、精選道長引用林道長 */
function home(issues: RawPublishIssue[], patch: Partial<PlanEntry> = {}): PlanEntry {
  return entry({
    apiKind: 'HOME',
    title: '首頁',
    published: true,
    refs: [
      { path: 'featuredServiceIds.0', targetId: SERVICE_ID, targetKind: 'SERVICE' },
      { path: 'featuredPriestIds.0', targetId: PRIEST_ID, targetKind: 'PRIEST' },
    ],
    check: done(issues),
    ...patch,
  })
}

function temple(issues: RawPublishIssue[]): PlanEntry {
  return entry({
    apiKind: 'TEMPLE',
    title: '宮廟沿革',
    published: true,
    refs: [{ path: 'mainDeityId', targetId: DEITY_ID, targetKind: 'DEITY' }],
    check: done(issues),
  })
}

const SERVICE_NOT_PUBLISHED: RawPublishIssue = { path: 'featuredServiceIds.0', category: 'REFERENCE', message: '引用的服務尚未發布' }
/** 私人預覽站（Cloudflare）：圖片與引用合併成一則，沒有欄位 */
const GENERIC_REFERENCE: RawPublishIssue = { path: '', category: 'REFERENCE', message: '請確認引用的圖片仍可使用，且相關內容都已發布' }

function evaluation(entries: PlanEntry[], key: string, unticked: string[] = []): Evaluation | undefined {
  return evaluatePlan(entries, new Set(unticked)).evaluations.get(key)
}

describe('isPendingChange', () => {
  it('列入從未發布的新內容與已發布但有修改的內容', () => {
    expect(isPendingChange(status({}))).toBe(true)
    expect(isPendingChange(status({ published: true, everPublished: true }))).toBe(true)
  })

  it('不列入封存、下架中（曾發布但目前不公開）與沒有修改的內容', () => {
    expect(isPendingChange(status({ archived: true }))).toBe(false)
    expect(isPendingChange(status({ everPublished: true, published: false }))).toBe(false)
    expect(isPendingChange(status({ published: true, everPublished: true, hasUnpublishedChanges: false }))).toBe(false)
  })
})

describe('sortForPublish', () => {
  it('先發布多筆內容（活動、服務、神明、道長），再發布宮廟、首頁、網站設定；同種類維持原順序', () => {
    const items = [
      { apiKind: 'SITE_SETTINGS' as const, n: 1 },
      { apiKind: 'HOME' as const, n: 2 },
      { apiKind: 'SERVICE' as const, n: 3 },
      { apiKind: 'TEMPLE' as const, n: 4 },
      { apiKind: 'PRIEST' as const, n: 5 },
      { apiKind: 'SERVICE' as const, n: 6 },
      { apiKind: 'EVENT' as const, n: 7 },
      { apiKind: 'DEITY' as const, n: 8 },
    ]
    expect(sortForPublish(items).map((item) => `${item.apiKind}${item.n}`)).toEqual([
      'EVENT7',
      'SERVICE3',
      'SERVICE6',
      'DEITY8',
      'PRIEST5',
      'TEMPLE4',
      'HOME2',
      'SITE_SETTINGS1',
    ])
  })
})

describe('entryRefsOf', () => {
  it('首頁的精選服務與精選道長、宮廟的主祀神明（欄位路徑與後端相同）', () => {
    const homePayload = initialPayload('HOME', { featuredServiceIds: ['s1', 's2'], featuredPriestIds: ['p1'] })
    expect(entryRefsOf(homePayload)).toEqual([
      { path: 'featuredServiceIds.0', targetId: 's1', targetKind: 'SERVICE' },
      { path: 'featuredServiceIds.1', targetId: 's2', targetKind: 'SERVICE' },
      { path: 'featuredPriestIds.0', targetId: 'p1', targetKind: 'PRIEST' },
    ])
    expect(entryRefsOf(initialPayload('TEMPLE', { mainDeityId: 'd1' }))).toEqual([{ path: 'mainDeityId', targetId: 'd1', targetKind: 'DEITY' }])
    expect(entryRefsOf(initialPayload('TEMPLE', {}))).toEqual([])
    expect(entryRefsOf(initialPayload('SERVICE', { name: '平安燈' }))).toEqual([])
  })
})

describe('evaluatePlan', () => {
  it('檢查通過的項目預設勾選；取消勾選後不列入', () => {
    const entries = [service(), priest()]
    expect([...evaluatePlan(entries, new Set()).selected]).toEqual([service().key, priest().key])
    expect([...evaluatePlan(entries, new Set([service().key])).selected]).toEqual([priest().key])
  })

  it('檢查沒通過：不能發布，列出問題', () => {
    const missing = { path: 'name', category: 'MISSING', message: '請填寫服務名稱' }
    const plan = evaluatePlan([service({ check: done([missing]) })], new Set())
    expect(plan.evaluations.get(service().key)).toEqual({ state: 'blocked', issues: [missing], dependencyProblems: [] })
    expect(plan.selected.size).toBe(0)
  })

  it('檢查中或檢查失敗的項目不勾選', () => {
    const error = new Error('網路中斷')
    const entries = [service({ check: { state: 'checking' } }), priest({ check: { state: 'failed', error } })]
    const plan = evaluatePlan(entries, new Set())
    expect(plan.evaluations.get(service().key)).toEqual({ state: 'checking' })
    expect(plan.evaluations.get(priest().key)).toEqual({ state: 'check-failed', error })
    expect(plan.selected.size).toBe(0)
  })

  it('逐欄的引用問題：對象在同一批且可發布 → 會一起發布', () => {
    const entries = [service(), priest(), home([SERVICE_NOT_PUBLISHED])]
    const result = evaluation(entries, home([]).key)
    expect(result).toEqual({ state: 'ready', unchanged: false, companions: [{ key: service().key, apiKind: 'SERVICE', title: '平安燈' }] })
    expect(evaluatePlan(entries, new Set()).selected.has(home([]).key)).toBe(true)
  })

  it('取消勾選被引用的對象 → 引用的一方改為不能發布並寫出原因；重新勾選後恢復', () => {
    const entries = [service(), home([SERVICE_NOT_PUBLISHED])]
    const blocked = evaluatePlan(entries, new Set([service().key]))
    expect(blocked.evaluations.get(home([]).key)).toEqual({
      state: 'blocked',
      issues: [],
      dependencyProblems: [expect.stringContaining('服務「平安燈」，它這次沒有勾選')],
    })
    expect(blocked.selected.has(home([]).key)).toBe(false)
    expect(evaluatePlan(entries, new Set()).selected.has(home([]).key)).toBe(true)
  })

  it('被引用的對象本身有問題 → 引用的一方也不能發布', () => {
    const entries = [service({ check: done([{ path: 'name', category: 'MISSING', message: '請填寫服務名稱' }]) }), home([SERVICE_NOT_PUBLISHED])]
    expect(evaluation(entries, home([]).key)).toEqual({
      state: 'blocked',
      issues: [],
      dependencyProblems: [expect.stringContaining('要一起發布的服務「平安燈」還有問題要先處理')],
    })
  })

  it('被引用的對象還在檢查 → 引用的一方也等待', () => {
    const entries = [service({ check: { state: 'checking' } }), home([SERVICE_NOT_PUBLISHED])]
    expect(evaluation(entries, home([]).key)).toEqual({ state: 'checking' })
  })

  it('引用對象不在這一批（例如已封存、不存在）→ 保留原本的問題', () => {
    const archived = { path: 'featuredPriestIds.0', category: 'REFERENCE', message: '引用的道長已封存' }
    const entries = [service(), home([SERVICE_NOT_PUBLISHED, archived])]
    expect(evaluation(entries, home([]).key)).toEqual({ state: 'blocked', issues: [archived], dependencyProblems: [] })
  })

  it('引用到下架中的內容：說明是哪一筆、要怎麼處理', () => {
    const priestIssue = { path: 'featuredPriestIds.0', category: 'REFERENCE', message: '引用的道長尚未發布' }
    const unavailable = new Map([[priest().key, { apiKind: 'PRIEST' as const, title: '林道長' }]])
    const plan = evaluatePlan([home([priestIssue])], new Set(), unavailable)
    expect(plan.evaluations.get(home([]).key)).toEqual({
      state: 'blocked',
      issues: [{ ...priestIssue, message: '引用的道長「林道長」目前已下架，請先到它的編輯頁重新發布，或改選其他項目。' }],
      dependencyProblems: [],
    })
  })

  it('私人預覽站的整筆引用問題：引用的未上線內容都在這一批且可發布 → 會一起發布', () => {
    const entries = [service(), priest(), home([GENERIC_REFERENCE])]
    const result = evaluation(entries, home([]).key)
    expect(result).toMatchObject({ state: 'ready', companions: [{ title: '平安燈' }, { title: '林道長' }] })
    // 取消其中一個 → 不能發布
    expect(evaluation(entries, home([]).key, [priest().key])).toMatchObject({ state: 'blocked', dependencyProblems: [expect.stringContaining('林道長')] })
  })

  it('私人預覽站的整筆引用問題：沒有引用未上線的內容（例如是圖片的問題）→ 保留問題', () => {
    const entries = [service({ published: true }), priest({ published: true }), home([GENERIC_REFERENCE])]
    expect(evaluation(entries, home([]).key)).toEqual({ state: 'blocked', issues: [GENERIC_REFERENCE], dependencyProblems: [] })
  })

  it('私人預覽站的整筆引用問題：還引用了下架中的內容 → 一起發布也解決不了，補上說明', () => {
    const unavailable = new Map([[priest().key, { apiKind: 'PRIEST' as const, title: '林道長' }]])
    const plan = evaluatePlan([service(), home([GENERIC_REFERENCE])], new Set(), unavailable)
    expect(plan.evaluations.get(home([]).key)).toEqual({
      state: 'blocked',
      issues: [GENERIC_REFERENCE, { path: 'featuredPriestIds.0', category: 'REFERENCE', message: expect.stringContaining('「林道長」目前已下架') }],
      dependencyProblems: [],
    })
  })

  it('宮廟的主祀神明：同一批的神明分類是「主祀」→ 會一起發布', () => {
    const issue = { path: 'mainDeityId', category: 'REFERENCE', message: '引用的神明尚未發布' }
    expect(evaluation([deity(), temple([issue])], temple([]).key)).toMatchObject({ state: 'ready', companions: [{ title: '玄天上帝' }] })
  })

  it('宮廟的主祀神明：同一批的神明改成非主祀分類 → 宮廟不能發布；取消勾選該神明後，宮廟照公開版本檢查', () => {
    const entries = [deity({ category: 'COMPANION', published: true }), temple([])]
    expect(evaluation(entries, temple([]).key)).toEqual({
      state: 'blocked',
      issues: [],
      dependencyProblems: [expect.stringContaining('主祀神明「玄天上帝」這次要發布的分類是「陪祀」')],
    })
    expect(evaluation(entries, temple([]).key, [deity().key])).toMatchObject({ state: 'ready', companions: [] })
  })

  it('宮廟的主祀神明還沒發布、分類又不是主祀 → 不能發布', () => {
    const issue = { path: 'mainDeityId', category: 'REFERENCE', message: '引用的神明尚未發布' }
    const result = evaluation([deity({ category: 'GUARDIAN' }), temple([issue])], temple([]).key)
    expect(result).toMatchObject({ state: 'blocked', dependencyProblems: [expect.stringContaining('分類是「護法」')] })
  })
})

describe('runPublishBatch', () => {
  function item(apiKind: RunItem['apiKind'], title: string, companions: RunItem['companions'] = []): RunItem {
    return { key: itemKey(apiKind, title), apiKind, id: title, title, expectedVersion: 3, companions }
  }
  const lamp = item('SERVICE', '平安燈')
  const event = item('EVENT', '中元法會')
  const homeItem = item('HOME', '首頁', [{ key: lamp.key, apiKind: 'SERVICE', title: '平安燈' }])
  const settings = item('SITE_SETTINGS', '網站設定')

  it('依發布順序逐筆發布，帶上畫面上的草稿版本，並回報進度', async () => {
    const publish = vi.fn((target: RunItem) => Promise.resolve({ unchanged: target.key === settings.key }))
    const progress: RunProgress[] = []
    const outcomes = await runPublishBatch([settings, homeItem, lamp, event], publish, { onProgress: (next) => progress.push(next) })

    expect(publish.mock.calls.map(([target]) => target.title)).toEqual(['中元法會', '平安燈', '首頁', '網站設定'])
    expect(publish.mock.calls[0][0].expectedVersion).toBe(3)
    expect(outcomes.map((outcome) => [outcome.item.title, outcome.status])).toEqual([
      ['中元法會', 'published'],
      ['平安燈', 'published'],
      ['首頁', 'published'],
      ['網站設定', 'unchanged'],
    ])
    expect(progress.map((step) => [step.done, step.current?.title ?? null])).toEqual([
      [0, '中元法會'],
      [1, '平安燈'],
      [2, '首頁'],
      [3, '網站設定'],
      [4, null],
    ])
  })

  it('某一筆失敗時繼續下一筆；引用它的項目略過、不嘗試發布', async () => {
    const failure = new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '資料已由其他人修改' })
    const publish = vi.fn((target: RunItem) => (target.key === lamp.key ? Promise.reject(failure) : Promise.resolve({ unchanged: false })))
    const outcomes = await runPublishBatch([homeItem, lamp, event, settings], publish)

    expect(publish.mock.calls.map(([target]) => target.title)).toEqual(['中元法會', '平安燈', '網站設定'])
    expect(outcomes).toEqual([
      { item: event, status: 'published' },
      { item: lamp, status: 'failed', error: failure },
      { item: homeItem, status: 'skipped', because: homeItem.companions },
      { item: settings, status: 'published' },
    ])
  })

  it('遇到需要整批停止的錯誤（登入失效）時丟出，不再發布後面的項目', async () => {
    const expired = new ApiError({ status: 401, code: 'UNAUTHENTICATED', message: '請重新登入' })
    const publish = vi.fn(() => Promise.reject(expired))
    await expect(runPublishBatch([event, settings], publish, { abort: (error) => error === expired })).rejects.toBe(expired)
    expect(publish).toHaveBeenCalledTimes(1)
  })
})
