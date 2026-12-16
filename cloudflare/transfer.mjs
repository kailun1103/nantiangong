import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import pg from 'pg'
import assert from 'node:assert/strict'

export async function insertRows(db, rows) {
  const statements = []
  for (const table of ['entries', 'revisions', 'media', 'files', 'thumbnails']) {
    for (const row of rows[table] ?? []) {
      const names = Object.keys(row)
      const query = 'INSERT INTO ' + table + '(' + names.join(',') + ') VALUES(' + names.map(() => '?').join(',') + ')'
      statements.push(db.prepare(query).bind(...Object.values(row)))
    }
  }
  for (const [revision, id] of rows.published) {
    statements.push(db.prepare('UPDATE entries SET published_id=? WHERE id=?').bind(revision, id))
  }
  for (let start = 0; start < statements.length; start += 20) await db.batch(statements.slice(start, start + 20))
}

export const VARIANTS = ['w400', 'w960', 'w1600', 'w2400']
const sha = (buf) => createHash('sha256').update(buf).digest('hex')
const iso = (date) => date?.toISOString() ?? null
const by = (row) => (row.created_by ? { id: row.created_by, displayName: row.display_name } : null)

// 僅接受獨立還原演練資料庫，連線一律唯讀。禁止讀取帳密或預約個資。
export async function fromDrill() {
  const url = new URL(process.env.CF_DRILL_URL)
  assert.equal(url.host, '127.0.0.1:55433')
  assert.match(url.pathname, /^\/cf_drill_[a-z0-9_]+$/)
  const root = resolve(process.env.CF_BACKUP_PATH)
  const manifest = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'))
  assert.equal(manifest.format, 'nantiangong-backup')
  const verified = new Map(manifest.files.map((f) => [f.path, f]))
  const client = new pg.Client({ connectionString: url.href })
  await client.connect()
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const query = async (sql) => (await client.query(sql)).rows
    const entries = [],
      revisions = [],
      published = [],
      media = [],
      files = [],
      thumbnails = []
    for (const e of await query(`SELECT e.*,b.id AS service_id,b.code,b.special_date_only,b.allow_multi_slot,
      u.display_name FROM content_entries e LEFT JOIN booking_services b ON e.id=b.content_entry_id
      LEFT JOIN admin_users u ON e.review_requested_by=u.id`)) {
      if (e.published_revision_id) published.push([e.published_revision_id, e.id])
      entries.push({
        id: e.id,
        kind: e.kind,
        slug: e.slug,
        draft: JSON.stringify(e.draft_payload),
        version: e.draft_version,
        first_published: iso(e.first_published_at),
        archived: iso(e.archived_at),
        created: iso(e.created_at),
        updated: iso(e.updated_at),
        review: e.review_requested_version
          ? JSON.stringify({
              requestedVersion: e.review_requested_version,
              requestedAt: iso(e.review_requested_at),
              requestedBy: { id: e.review_requested_by, displayName: e.display_name },
            })
          : null,
        booking: e.service_id
          ? JSON.stringify({
              serviceId: e.service_id,
              code: e.code,
              bookingEnabled: false,
              specialDateOnly: e.special_date_only,
              allowMultiSlot: e.allow_multi_slot,
            })
          : null,
      })
    }
    for (const r of await query(
      'SELECT r.*,u.display_name FROM content_revisions r LEFT JOIN admin_users u ON r.created_by=u.id',
    )) {
      revisions.push({
        id: r.id,
        entry_id: r.entry_id,
        num: r.revision_no,
        source: r.source,
        payload: JSON.stringify(r.payload),
        created: iso(r.created_at),
        author: JSON.stringify(by(r)),
      })
    }
    // 依寬度排序：w400 為縮圖、w960 為後台預覽，w1600／w2400 供寬螢幕的滿版照片
    const sizes = (await query(`SELECT * FROM media_variants WHERE variant IN (${VARIANTS.map((v) => `'${v}'`).join(',')})`)).sort(
      (a, b) => VARIANTS.indexOf(a.variant) - VARIANTS.indexOf(b.variant),
    )
    for (const m of await query('SELECT m.*,u.display_name FROM media_assets m LEFT JOIN admin_users u ON m.created_by=u.id')) {
      assert.equal(m.status, 'READY')
      const variants = []
      for (const v of sizes.filter((v) => v.media_id === m.id)) {
        assert.match(v.storage_key, /^variants\/[a-z0-9/-]+\.webp$/i)
        const key = 'media/' + v.storage_key
        const buffer = await readFile(resolve(root, key))
        const hash = sha(buffer)
        assert.equal(buffer.length, v.bytes)
        assert.equal(hash, verified.get(key)?.sha256)
        files.push({ media_id: m.id, variant: v.variant, object_key: v.storage_key, mime: v.mime, bytes: v.bytes, sha256: hash })
        for (let offset = 0; offset < buffer.length; offset += 45000) {
          thumbnails.push({
            media_id: m.id,
            variant: v.variant,
            part: offset / 45000,
            data: new Uint8Array(buffer.subarray(offset, offset + 45000)),
          })
        }
        variants.push({
          variant: v.variant,
          width: v.width,
          height: v.height,
          bytes: v.bytes,
          url: '/media/' + m.id + '/' + v.variant,
        })
      }
      assert.deepEqual(
        variants.map((v) => v.variant),
        VARIANTS,
      )
      // 與上傳相同：雜湊與大小沿用 w960，寬高為最大一張的尺寸
      const preview = variants[1]
      const largest = variants.at(-1)
      const hash = files.find((f) => f.media_id === m.id && f.variant === preview.variant).sha256
      const detail = {
        id: m.id,
        title: m.title,
        originalFilename: m.original_filename,
        mime: 'image/webp',
        bytes: preview.bytes,
        width: largest.width,
        height: largest.height,
        status: m.status,
        processingError: null,
        canRetry: false,
        category: m.category,
        tags: m.tags,
        defaultAlt: m.default_alt,
        focalX: m.focal_x ?? 0.5,
        focalY: m.focal_y ?? 0.5,
        version: m.version,
        trashedAt: iso(m.trashed_at),
        createdAt: iso(m.created_at),
        updatedAt: iso(m.updated_at),
        usageCount: 0,
        thumbnailUrl: variants[0].url,
        previewUrl: preview.url,
        variants,
        sha256: hash,
        source: 'IMPORT',
        createdBy: by(m),
        updatedBy: null,
      }
      media.push({ id: m.id, sha256: hash, detail: JSON.stringify(detail), version: m.version, created: iso(m.created_at) })
    }
    assert.equal(entries.length, manifest.database.counts.content_entries)
    assert.equal(revisions.length, manifest.database.counts.content_revisions)
    assert.equal(media.length, manifest.database.counts.media_assets)
    console.log('核對備份完成', {
      entries: entries.length,
      revisions: revisions.length,
      media: media.length,
      files: files.length,
    })
    return { entries, revisions, published, media, files, thumbnails }
  } finally {
    await client.end()
  }
}
