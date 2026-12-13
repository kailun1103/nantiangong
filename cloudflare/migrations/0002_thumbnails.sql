-- 只在免費 D1 存縮圖。小塊可讓資料搬移的 SQL 維持在每個 statement 100 KB 以下。
CREATE TABLE thumbnails (
  media_id TEXT NOT NULL,
  variant TEXT NOT NULL CHECK(variant IN ('w400','w960')),
  part INTEGER NOT NULL,
  data BLOB NOT NULL CHECK(length(data) <= 45000),
  PRIMARY KEY(media_id,variant,part),
  FOREIGN KEY(media_id,variant) REFERENCES files(media_id,variant)
);
