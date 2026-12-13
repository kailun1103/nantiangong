import type { D1Database } from '@cloudflare/workers-types'
import { type Actor, audit, credit, invalid, notFound, ok, pageOf, problem, generation, changeNumber, conflict } from './common'
import { type Row, type Revision, kinds, singleton, select, detail, listItem, validRefs, title } from './entries'
import { workflow, publishOrder } from './workflow'
import { createSchema, saveSchema, versionSchema } from './validation'

async function list(db: D1Database, kind: string, q: URLSearchParams) {
  const rows = (await db.prepare(select).bind(kind).all<Row>()).results
  const search = q.get('q')?.trim().toLowerCase() || ''
  const items = rows
    .map(listItem)
    .filter(
      (item) =>
        !!item.archivedAt === (q.get('archived') === 'true') &&
        (!search || (item.title + ' ' + (item.slug || '')).toLowerCase().includes(search)) &&
        (!q.get('status') || item.published === (q.get('status') === 'PUBLISHED')) &&
        (!q.get('pendingReview') || item.reviewPending === (q.get('pendingReview') === 'true')) &&
        (!q.get('hasUnpublishedChanges') || item.hasUnpublishedChanges === (q.get('hasUnpublishedChanges') === 'true')) &&
        (!q.get('category') || item.category === q.get('category')) &&
        (!q.get('dateFrom') || (item.date && item.date >= q.get('dateFrom')!)) &&
        (!q.get('dateTo') || (item.date && item.date <= q.get('dateTo')!)),
    )
  const field = q.get('sort') ?? 'order'
  items.sort((a, b) => {
    const diff =
      field === 'title'
        ? a.title.localeCompare(b.title, 'zh-TW')
        : field === 'date'
          ? (a.date ?? '').localeCompare(b.date ?? '')
          : field === 'updatedAt'
            ? a.updatedAt.localeCompare(b.updatedAt)
            : (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    return (q.get('order') === 'desc' ? -diff : diff) || a.id.localeCompare(b.id)
  })
  return pageOf(items, q)
}
async function revisions(db: D1Database, row: Row, revision: string | undefined, q: URLSearchParams) {
  const result = await db
    .prepare('SELECT * FROM revisions WHERE entry_id=? AND (? IS NULL OR id=?) ORDER BY num DESC')
    .bind(row.id, revision ?? null, revision ?? null)
    .all<Revision>()
  const items = result.results.map((r) => ({
    id: r.id,
    revisionNo: r.num,
    source: r.source,
    createdAt: r.created,
    createdBy: r.author ? JSON.parse(r.author) : null,
    title: title(JSON.parse(r.payload)),
    isPublished: r.id === row.published_id,
    payload: revision ? JSON.parse(r.payload) : undefined,
  }))
  return revision ? (items.length ? ok(items[0]) : notFound()) : pageOf(items, q)
}

export async function content(request: Request, db: D1Database, actor: Actor, parts: string[], q: URLSearchParams) {
  const [kind, id, action, revision] = parts
  if (!kinds.includes(kind) || parts.length > 4) return notFound()
  const get = request.method === 'GET'
  const post = request.method === 'POST'
  const now = new Date().toISOString()
  const user = JSON.stringify(credit(actor))
  if (!id && get) return list(db, kind, q)
  if (post && id === 'publish-order' && parts.length === 2 && !singleton(kind)) return publishOrder(request, db, actor, kind)
  const byId = (id: string) =>
    db
      .prepare(select + ' AND e.id=?')
      .bind(kind, id)
      .first<Row>()
  const row =
    id === 'singleton' && singleton(kind) ? await db.prepare(select).bind(kind).first<Row>() : id ? await byId(id) : null
  if (id && !row) return notFound()
  if (row && get && action === 'revisions') return revisions(db, row, revision, q)
  if (row && get && !action) return ok(detail(row))
  if (revision) return notFound()
  const submit = post && action === 'submit'
  const editDraft = request.method === 'PUT' && action === 'draft'
  if (row && !submit && !editDraft && action !== 'duplicate') return workflow(request, db, actor, row, action, q)
  if (get) return notFound()
  const marker = await generation(db)

  if (post && !singleton(kind) && (!id || action === 'duplicate')) {
    const newId = crypto.randomUUID()
    const result = createSchema.safeParse(row ? { payload: JSON.parse(row.draft) } : await request.json())
    if (!result.success || result.data.payload.kind !== kind || !(await validRefs(db, result.data.payload))) return invalid()
    const slug = result.data.slug || kind.toLowerCase() + '-' + newId.slice(0, 8)
    const booking =
      kind === 'SERVICE'
        ? JSON.stringify({
            serviceId: crypto.randomUUID(),
            code: slug,
            bookingEnabled: false,
            specialDateOnly: false,
            allowMultiSlot: false,
          })
        : null
    const [insert] = await db.batch([
      db
        .prepare(
          `INSERT INTO entries(id,kind,slug,draft,version,created,updated,author,booking)
        SELECT ?,?,?,?,1,?,?,?,? WHERE ${changeNumber}=? ON CONFLICT(kind,slug) DO NOTHING`,
        )
        .bind(newId, kind, slug, JSON.stringify(result.data.payload), now, now, user, booking, marker),
      audit(db, actor, 'create', newId),
    ])
    if (!insert.meta.changes && (await generation(db)) !== marker) return conflict()
    return insert.meta.changes ? ok(detail((await byId(newId))!)) : problem(409, 'SLUG_CONFLICT', '網址代稱已被使用')
  }
  if (!row || row.archived) return notFound()
  if (!submit && !editDraft) return notFound()
  const data = await request.json()
  if (data?.expectedVersion !== row.version)
    return Response.json(
      {
        error: {
          code: 'EDIT_CONFLICT',
          message: '其他人已更新這份草稿',
          current: detail(row),
        },
      },
      { status: 409 },
    )
  const parsed = submit ? versionSchema.safeParse(data) : saveSchema.safeParse(data)
  if (!parsed.success) return invalid('請檢查欄位長度、連結與長文格式')
  const edit = 'payload' in parsed.data ? (parsed.data as ReturnType<typeof saveSchema.parse>) : null
  if (edit && (edit.payload.kind !== kind || !(await validRefs(db, edit.payload))))
    return invalid('內容類型或引用的圖片、項目錯誤')
  const slug = edit?.slug ?? row.slug
  if (slug !== row.slug && (row.first_published || singleton(kind))) return invalid('此項目的網址不可修改')
  const review = submit
    ? JSON.stringify({ requestedVersion: row.version + 1, requestedAt: now, requestedBy: credit(actor) })
    : null
  const payload = edit ? JSON.stringify(edit.payload) : row.draft
  // 一個交易內以版本條件更新。失敗時 changes() 為 0，記錄與版本都不會新增。
  const batch = [
    db
      .prepare(
        `UPDATE entries SET draft=?,slug=?,version=version+1,updated=?,author=?,review=?
      WHERE id=? AND version=? AND archived IS NULL AND ${changeNumber}=?`,
      )
      .bind(payload, slug, now, user, review, row.id, parsed.data.expectedVersion, marker),
    audit(db, actor, submit ? 'submit' : 'draft', row.id),
  ]
  if (submit || edit?.checkpoint) {
    batch.push(
      db
        .prepare(
          `INSERT INTO revisions(id,entry_id,num,source,payload,created,author)
      SELECT ?,?,(SELECT COALESCE(MAX(num),0)+1 FROM revisions WHERE entry_id=?),?,?,?,? WHERE changes()=1`,
        )
        .bind(crypto.randomUUID(), row.id, row.id, submit ? 'SUBMIT' : 'CHECKPOINT', payload, now, user),
    )
  }
  batch.push(db.prepare(select + ' AND e.id=?').bind(kind, row.id))
  try {
    const results = await db.batch<Row>(batch)
    if (!results.at(-1)!.results[0]) return notFound()
    const current = detail(results.at(-1)!.results[0])
    return results[0].meta.changes
      ? ok(current)
      : Response.json(
          {
            error: {
              code: 'EDIT_CONFLICT',
              message: '其他人已更新這份草稿',
              current,
            },
          },
          { status: 409 },
        )
  } catch (e) {
    if (String(e).includes('UNIQUE constraint failed: entries.kind, entries.slug'))
      return problem(409, 'SLUG_CONFLICT', '網址代稱已被使用')
    throw e
  }
}
