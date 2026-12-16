-- 大圖：滿版照片在寬螢幕需要 1600／2400 像素寬的版本，否則 960 的縮圖會被放大而模糊。
-- SQLite 無法修改既有的 CHECK，因此重建縮圖表，再把原有資料原樣搬回。
CREATE TABLE thumbnails_next (
  media_id TEXT NOT NULL,
  variant TEXT NOT NULL CHECK(variant IN ('w400','w960','w1600','w2400')),
  part INTEGER NOT NULL,
  data BLOB NOT NULL CHECK(length(data) <= 45000),
  PRIMARY KEY(media_id,variant,part),
  FOREIGN KEY(media_id,variant) REFERENCES files(media_id,variant)
);
INSERT INTO thumbnails_next(media_id,variant,part,data) SELECT media_id,variant,part,data FROM thumbnails;
DROP TABLE thumbnails;
ALTER TABLE thumbnails_next RENAME TO thumbnails;
