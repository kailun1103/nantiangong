import type { DeityCategory, PayloadByApiKind } from '../../../components/admin/content/model/payloads'
import { DEITY_CATEGORY_LABELS } from '../../../components/admin/content/model/payloads'
import type { EntryStatus } from '../../../components/admin/content/model/status'
import { CONTENT_ITEM_LABELS, kindFromApi, type ApiContentKind } from '../../../pages/admin/content/kinds'
import type { RawPublishIssue } from './errors'

/*
 * 「發布變更」（/admin/publish）的純邏輯：哪些內容列入、發布順序、同一批裡的引用。
 *
 * 引用：首頁的精選服務／精選道長、宮廟資料的主祀神明會指向多筆內容（與後端 content-refs.ts 的 collectEntryRefs 相同）。
 * 引用對象還沒發布時，單筆的發布前檢查會不通過：
 * - 正式後端（Nest）逐欄回報 REFERENCE（path 為 featuredServiceIds.0、mainDeityId 等）；
 * - 私人預覽站（Cloudflare）只回一則 path 為空的 REFERENCE（圖片與引用合在一起檢查）。
 * 如果引用對象就在這一批、有勾選、本身也通過檢查，先發布它再發布引用的一方就沒問題，
 * 所以把這類問題視為「會一起發布」；對象沒勾選或本身有問題時，引用的一方改為不能發布並寫出原因。
 */

/** 發布順序：先發布會被引用的多筆內容，再發布引用它們的單筆內容 */
export const PUBLISH_ORDER: readonly ApiContentKind[] = ['EVENT', 'SERVICE', 'DEITY', 'PRIEST', 'TEMPLE', 'HOME', 'SITE_SETTINGS']

/** 畫面分組順序：與後台選單「網站內容」一致 */
export const DISPLAY_ORDER: readonly ApiContentKind[] = ['HOME', 'EVENT', 'SERVICE', 'TEMPLE', 'DEITY', 'PRIEST', 'SITE_SETTINGS']

/** 曾經發布、目前下架中 */
export function isWithdrawn(status: Pick<EntryStatus, 'everPublished' | 'published'>): boolean {
  return status.everPublished && !status.published
}

/**
 * 列入「發布變更」：有未發布的修改、沒有封存，也不是下架中的內容。
 * 下架是刻意讓它從網站消失，不能在一次發布裡默默重新上線；要上線請到該筆的編輯頁發布。
 */
export function isPendingChange(item: { status: Pick<EntryStatus, 'hasUnpublishedChanges' | 'archived' | 'everPublished' | 'published'> }): boolean {
  return item.status.hasUnpublishedChanges && !item.status.archived && !isWithdrawn(item.status)
}

/** 一筆內容在這一批裡的識別（種類＋id；id 不分大小寫，與後端引用相同） */
export function itemKey(apiKind: ApiContentKind, id: string): string {
  return `${apiKind}:${id.toLowerCase()}`
}

/** 依發布順序排列（同種類維持原順序） */
export function sortForPublish<T extends { apiKind: ApiContentKind }>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => PUBLISH_ORDER.indexOf(a.item.apiKind) - PUBLISH_ORDER.indexOf(b.item.apiKind) || a.index - b.index)
    .map(({ item }) => item)
}

/* ---------- 引用 ---------- */

export type RefTargetKind = 'SERVICE' | 'PRIEST' | 'DEITY'

export interface EntryRef {
  /** 草稿裡的欄位路徑（與後端發布前檢查的 path 相同） */
  path: string
  targetId: string
  targetKind: RefTargetKind
}

/** 草稿對其他內容的引用（同後端 collectEntryRefs） */
export function entryRefsOf(payload: PayloadByApiKind[ApiContentKind]): EntryRef[] {
  if (payload.kind === 'HOME') {
    return [
      ...payload.featuredServiceIds.map((id, index) => ({ path: `featuredServiceIds.${index}`, targetId: id, targetKind: 'SERVICE' as const })),
      ...payload.featuredPriestIds.map((id, index) => ({ path: `featuredPriestIds.${index}`, targetId: id, targetKind: 'PRIEST' as const })),
    ]
  }
  if (payload.kind === 'TEMPLE' && payload.mainDeityId) return [{ path: 'mainDeityId', targetId: payload.mainDeityId, targetKind: 'DEITY' }]
  return []
}

/* ---------- 檢查與勾選 ---------- */

export type CheckState =
  | { state: 'checking' }
  | { state: 'failed'; error: unknown }
  | { state: 'done'; issues: RawPublishIssue[]; unchanged: boolean }

/** 規劃時需要的每筆資料 */
export interface PlanEntry {
  key: string
  apiKind: ApiContentKind
  title: string
  /** 目前有公開版本 */
  published: boolean
  /** 神明草稿的分類（發布後就是公開的分類）；其他種類為 null */
  category: DeityCategory | null
  /** 草稿對其他內容的引用；內容還在載入時為 null */
  refs: EntryRef[] | null
  check: CheckState
}

export interface Companion {
  key: string
  apiKind: ApiContentKind
  title: string
}

export type Evaluation =
  | { state: 'checking' }
  | { state: 'check-failed'; error: unknown }
  /** issues：需要到編輯頁處理的問題；dependencyProblems：同一批裡要一起發布的項目出了狀況 */
  | { state: 'blocked'; issues: RawPublishIssue[]; dependencyProblems: string[] }
  /** companions：會和這一筆一起發布、而且必須先發布的項目 */
  | { state: 'ready'; companions: Companion[]; unchanged: boolean }

export interface Plan {
  evaluations: Map<string, Evaluation>
  /** 實際勾選（可以發布且沒有被取消勾選）的項目 */
  selected: Set<string>
}

/** 不在這一批、但已知目前不公開的內容（下架中），用來說明引用為什麼不能一起解決 */
export type UnavailableTargets = ReadonlyMap<string, { apiKind: ApiContentKind; title: string }>

function itemLabel(apiKind: ApiContentKind): string {
  return CONTENT_ITEM_LABELS[kindFromApi(apiKind)]
}

function withdrawnMessage(target: { apiKind: ApiContentKind; title: string }): string {
  return `引用的${itemLabel(target.apiKind)}「${target.title}」目前已下架，請先到它的編輯頁重新發布，或改選其他項目。`
}

/**
 * 評估每一筆能不能發布。
 * @param entries 列入這一批的項目
 * @param unticked 使用者取消勾選的項目（其他可發布的項目預設都勾選）
 * @param unavailable 下架中的內容（不在這一批）
 */
export function evaluatePlan(entries: readonly PlanEntry[], unticked: ReadonlySet<string>, unavailable: UnavailableTargets = new Map()): Plan {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]))
  const evaluations = new Map<string, Evaluation>()
  const visiting = new Set<string>()

  const targetOf = (ref: EntryRef) => byKey.get(itemKey(ref.targetKind, ref.targetId))
  const unavailableOf = (ref: EntryRef) => unavailable.get(itemKey(ref.targetKind, ref.targetId))

  function isSelected(entry: PlanEntry): boolean {
    return evaluate(entry).state === 'ready' && !unticked.has(entry.key)
  }

  function evaluate(entry: PlanEntry): Evaluation {
    const cached = evaluations.get(entry.key)
    if (cached) return cached
    // 引用只會從單筆內容指向多筆內容，不會循環；保險起見遇到循環視為不能發布
    if (visiting.has(entry.key)) return { state: 'blocked', issues: [], dependencyProblems: ['引用彼此循環，請分別到編輯頁發布。'] }
    visiting.add(entry.key)
    const result = compute(entry)
    visiting.delete(entry.key)
    evaluations.set(entry.key, result)
    return result
  }

  /** 這個 REFERENCE 問題能不能靠同一批的項目解決；可以時回傳要一起發布的引用 */
  function coveredRefs(entry: PlanEntry, refs: EntryRef[], issue: RawPublishIssue): EntryRef[] {
    if (issue.path) {
      // 逐欄回報：只有引用對象就在這一批時才能一起解決（不存在、已封存、下架中的對象不在這一批）
      const ref = refs.find((candidate) => candidate.path === issue.path)
      return ref && targetOf(ref) ? [ref] : []
    }
    // 整筆回報（私人預覽站）：推定是「引用的內容還沒發布」造成的；
    // 沒有這類引用（例如是圖片的問題），或還引用了下架中的內容時，一起發布也解決不了
    if (refs.some((ref) => unavailableOf(ref))) return []
    return refs.filter((ref) => {
      const target = targetOf(ref)
      return target !== undefined && !target.published && target.key !== entry.key
    })
  }

  function compute(entry: PlanEntry): Evaluation {
    if (entry.check.state === 'failed') return { state: 'check-failed', error: entry.check.error }
    if (entry.check.state === 'checking' || entry.refs === null) return { state: 'checking' }
    const refs = entry.refs

    const issues: RawPublishIssue[] = []
    const dependencies = new Map<string, PlanEntry>()
    let genericReference = false
    for (const issue of entry.check.issues) {
      const covered = issue.category === 'REFERENCE' ? coveredRefs(entry, refs, issue) : []
      if (covered.length) {
        for (const ref of covered) {
          const target = targetOf(ref)
          if (target) dependencies.set(target.key, target)
        }
        continue
      }
      // 引用到下架中的內容：後端只說「尚未發布」，這裡寫清楚是哪一筆、要怎麼處理
      const ref = issue.category === 'REFERENCE' && issue.path ? refs.find((candidate) => candidate.path === issue.path) : undefined
      const withdrawn = ref && unavailableOf(ref)
      issues.push(withdrawn ? { ...issue, message: withdrawnMessage(withdrawn) } : issue)
      if (issue.category === 'REFERENCE' && !issue.path) genericReference = true
    }
    // 整筆回報的引用問題沒有指出欄位：補上下架中的引用對象
    if (genericReference) {
      for (const ref of refs) {
        const withdrawn = unavailableOf(ref)
        if (withdrawn) issues.push({ path: ref.path, category: 'REFERENCE', message: withdrawnMessage(withdrawn) })
      }
    }

    const problems: string[] = []
    const companions: Companion[] = []
    let waiting = false
    for (const target of dependencies.values()) {
      const label = `${itemLabel(target.apiKind)}「${target.title}」`
      const state = evaluate(target).state
      if (state === 'checking') waiting = true
      else if (state !== 'ready') problems.push(`要一起發布的${label}還有問題要先處理，處理好之後這一項才能發布。`)
      else if (unticked.has(target.key)) problems.push(`引用了還沒上線的${label}，它這次沒有勾選。請一起勾選，或到「去修改」改選其他項目。`)
      else companions.push({ key: target.key, apiKind: target.apiKind, title: target.title })
    }

    // 主祀神明必須是「主祀」分類：同一批裡要發布的神明把分類改掉時，宮廟資料就不能接著發布
    for (const ref of refs) {
      if (ref.path !== 'mainDeityId') continue
      const target = targetOf(ref)
      if (!target || target.category === null || target.category === 'MAIN') continue
      if (evaluate(target).state === 'checking') waiting = true
      else if (isSelected(target)) {
        problems.push(
          `主祀神明「${target.title}」這次要發布的分類是「${DEITY_CATEGORY_LABELS[target.category]}」，宮廟資料的主祀必須是「主祀」分類的神明。請把它的分類改成「主祀」，或取消勾選「${target.title}」。`,
        )
      }
    }

    if (issues.length) return { state: 'blocked', issues, dependencyProblems: problems }
    if (waiting) return { state: 'checking' }
    if (problems.length) return { state: 'blocked', issues: [], dependencyProblems: problems }
    return { state: 'ready', companions, unchanged: entry.check.unchanged }
  }

  const selected = new Set<string>()
  for (const entry of entries) {
    if (isSelected(entry)) selected.add(entry.key)
  }
  return { evaluations, selected }
}

/* ---------- 依序發布 ---------- */

export interface RunItem {
  key: string
  apiKind: ApiContentKind
  id: string
  title: string
  /** 畫面上看到的草稿版本；發布時帶給後端，草稿被別人改過就不會發布 */
  expectedVersion: number
  /** 必須先發布成功的項目 */
  companions: Companion[]
}

export type RunOutcome =
  | { item: RunItem; status: 'published' | 'unchanged' }
  | { item: RunItem; status: 'failed'; error: unknown }
  /** 要一起發布的項目沒有發布成功，這一筆就不嘗試 */
  | { item: RunItem; status: 'skipped'; because: Companion[] }

export interface RunProgress {
  /** 已處理幾項 */
  done: number
  total: number
  /** 正在發布的項目；全部處理完為 null */
  current: RunItem | null
  outcomes: RunOutcome[]
}

/**
 * 依發布順序逐筆發布；某一筆失敗時繼續下一筆，但引用它的項目會略過。
 * @param abort 遇到這類錯誤時整批停止並丟出（例如登入失效，後面每一筆都會失敗）
 */
export async function runPublishBatch(
  items: readonly RunItem[],
  publish: (item: RunItem) => Promise<{ unchanged: boolean }>,
  options: { onProgress?: (progress: RunProgress) => void; abort?: (error: unknown) => boolean } = {},
): Promise<RunOutcome[]> {
  const ordered = sortForPublish(items)
  const outcomes: RunOutcome[] = []
  const succeeded = new Set<string>()
  const report = (current: RunItem | null) => options.onProgress?.({ done: outcomes.length, total: ordered.length, current, outcomes: [...outcomes] })

  for (const item of ordered) {
    const missing = item.companions.filter((companion) => !succeeded.has(companion.key))
    if (missing.length) {
      outcomes.push({ item, status: 'skipped', because: missing })
      continue
    }
    report(item)
    try {
      const result = await publish(item)
      outcomes.push({ item, status: result.unchanged ? 'unchanged' : 'published' })
      succeeded.add(item.key)
    } catch (error) {
      if (options.abort?.(error)) throw error
      outcomes.push({ item, status: 'failed', error })
    }
  }
  report(null)
  return outcomes
}
