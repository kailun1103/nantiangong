-- 首頁主視覺高解析版 hero-{焦點}-{寬}／hero-full-{寬}（名稱規則見 apps/api/src/modules/content/public-image.ts），
-- 由 cloudflare/hero-images.mjs 從原檔產生後上傳。縮圖表的 CHECK 只允許四種一般尺寸，SQLite 無法修改既有的 CHECK，
-- 因此與 0005 相同重建縮圖表，再把原有資料原樣搬回。Worker 不依賴此 migration：未套用時只是沒有 hero-* 檔案。
CREATE TABLE thumbnails_next (
  media_id TEXT NOT NULL,
  variant TEXT NOT NULL CHECK(variant IN ('w400','w960','w1600','w2400') OR (
    (variant GLOB 'hero-full-*' OR variant GLOB 'hero-[0-9][0-9][0-9][0-9]-*') AND length(variant) BETWEEN 13 AND 15 AND NOT substr(variant,11) GLOB '*[^0-9]*')),
  part INTEGER NOT NULL,
  data BLOB NOT NULL CHECK(length(data) <= 45000),
  PRIMARY KEY(media_id,variant,part),
  FOREIGN KEY(media_id,variant) REFERENCES files(media_id,variant)
);
INSERT INTO thumbnails_next(media_id,variant,part,data) SELECT media_id,variant,part,data FROM thumbnails;
DROP TABLE thumbnails;
ALTER TABLE thumbnails_next RENAME TO thumbnails;
