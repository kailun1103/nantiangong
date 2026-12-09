-- 媒體：記錄處理失敗原因、原檔 SHA-256 唯一，以及 Prisma 無法表達的 CHECK 限制（只動 media_* 表）

-- 最近一次處理失敗的原因；處理成功後清除
ALTER TABLE "media_assets" ADD COLUMN "processing_error" TEXT;

-- 同一原檔只保留一筆：上傳與匯入相同內容時回傳既有媒體，不另建資產
DROP INDEX "media_assets_sha256_idx";
CREATE UNIQUE INDEX "media_assets_sha256_key" ON "media_assets"("sha256");

-- SHA-256 必須是 64 字元小寫 hex；焦點為 0–1 的相對座標
ALTER TABLE "media_assets"
  ADD CONSTRAINT "media_assets_sha256_format_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "media_assets_focal_range_check" CHECK (
    ("focal_x" IS NULL OR ("focal_x" >= 0 AND "focal_x" <= 1))
    AND ("focal_y" IS NULL OR ("focal_y" >= 0 AND "focal_y" <= 1))
  ),
  ADD CONSTRAINT "media_assets_bytes_check" CHECK ("bytes" >= 0);

-- 衍生圖只允許固定的長邊規格
ALTER TABLE "media_variants"
  ADD CONSTRAINT "media_variants_variant_check" CHECK ("variant" IN ('w400', 'w960', 'w1600', 'w2400')),
  ADD CONSTRAINT "media_variants_dimensions_check" CHECK ("width" > 0 AND "height" > 0 AND "bytes" >= 0);
