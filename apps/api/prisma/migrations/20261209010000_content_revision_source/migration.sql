-- content：版本來源與第一次發布時間（只動 content 表）

-- 版本快照的來源；PUBLISH／ORDER／SEED 建立時即成為公開版本
CREATE TYPE "content_revision_source" AS ENUM ('SEED', 'CHECKPOINT', 'SUBMIT', 'PUBLISH', 'ORDER');

ALTER TABLE "content_revisions"
  ADD COLUMN "source" "content_revision_source" NOT NULL DEFAULT 'CHECKPOINT';

-- 第一次發布的時間；有值後 slug 固定（下架後仍保留）
ALTER TABLE "content_entries"
  ADD COLUMN "first_published_at" TIMESTAMPTZ(3);

-- 既有的公開內容視為已發布過
UPDATE "content_entries" e
SET "first_published_at" = r."created_at"
FROM "content_revisions" r
WHERE e."published_revision_id" = r."id" AND e."first_published_at" IS NULL;
