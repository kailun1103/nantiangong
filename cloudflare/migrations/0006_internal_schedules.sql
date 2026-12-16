-- 內部行程：後台行事曆用，不公開。與內部行程重疊的時間不能建立或移入時段（由程式檢查）；
-- 既有時段不受影響，在已有時段的時間建立或修改行程也允許。
-- 時間一律存 Date.toISOString() 的 UTC 字串；整天的行程存台北當日 00:00 到次日 00:00。
-- 編號跳過 0005：另一個分支的 0005_large_images.sql 尚未合併。Wrangler 依檔名記錄已套用的 migration，跳號不影響套用。
CREATE TABLE internal_schedules (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  note TEXT,
  all_day INTEGER NOT NULL CHECK (all_day IN (0,1)),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by TEXT,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  CHECK (ends_at > starts_at)
);
CREATE INDEX internal_schedules_by_start ON internal_schedules(starts_at);
