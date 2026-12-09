-- Prisma schema 無法表達的資料庫限制。Prisma migrate diff 不會管理 CHECK／EXCLUDE／partial index，
-- 因此修改相關欄位時要在新的 migration 內手動調整這些限制。

-- 時段：結束必須晚於開始、名額至少 1
ALTER TABLE "appointment_slots"
  ADD CONSTRAINT "appointment_slots_time_range_check" CHECK ("ends_at" > "starts_at"),
  ADD CONSTRAINT "appointment_slots_capacity_check" CHECK ("capacity" >= 1);

-- 時段：所有時段共用同一組接待資源，以 [start, end) 判斷，允許前後相接、禁止重疊。
-- 由資料庫保證，併發建立重疊時段時其中一筆會以 23P01 失敗。
ALTER TABLE "appointment_slots"
  ADD CONSTRAINT "appointment_slots_no_overlap"
  EXCLUDE USING gist (tstzrange("starts_at", "ends_at", '[)') WITH &&);

-- 內容：單筆內容（HOME、TEMPLE、SITE_SETTINGS）必須有 key，讓 (kind, key) 唯一限制生效
ALTER TABLE "content_entries"
  ADD CONSTRAINT "content_entries_singleton_key_check"
  CHECK ("kind" NOT IN ('HOME', 'TEMPLE', 'SITE_SETTINGS') OR "key" IS NOT NULL);

-- 媒體引用：DRAFT 不指向版本；REVISION 必須指向版本（版本屬於同 entry 由複合外鍵保證）
ALTER TABLE "content_media_refs"
  ADD CONSTRAINT "content_media_refs_scope_revision_check"
  CHECK (
    ("scope" = 'DRAFT' AND "revision_id" IS NULL)
    OR ("scope" = 'REVISION' AND "revision_id" IS NOT NULL)
  );

-- 草稿與版本各自的 field_path 唯一；用 partial index 避免 NULL revision_id 讓唯一限制失效
CREATE UNIQUE INDEX "content_media_refs_draft_field_key"
  ON "content_media_refs" ("entry_id", "field_path")
  WHERE "scope" = 'DRAFT';

CREATE UNIQUE INDEX "content_media_refs_revision_field_key"
  ON "content_media_refs" ("revision_id", "field_path")
  WHERE "scope" = 'REVISION';

-- 內容引用：規則同媒體引用
ALTER TABLE "content_entry_refs"
  ADD CONSTRAINT "content_entry_refs_scope_revision_check"
  CHECK (
    ("scope" = 'DRAFT' AND "revision_id" IS NULL)
    OR ("scope" = 'REVISION' AND "revision_id" IS NOT NULL)
  );

CREATE UNIQUE INDEX "content_entry_refs_draft_field_key"
  ON "content_entry_refs" ("entry_id", "field_path")
  WHERE "scope" = 'DRAFT';

CREATE UNIQUE INDEX "content_entry_refs_revision_field_key"
  ON "content_entry_refs" ("revision_id", "field_path")
  WHERE "scope" = 'REVISION';
