-- 私人編輯站獨立存放，永遠不複製密碼、登入狀態、邀請、預約者資料。
CREATE TABLE editors (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE COLLATE NOCASE NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1))
);
CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('HOME','TEMPLE','SITE_SETTINGS','SERVICE','EVENT','DEITY','PRIEST')),
  slug TEXT,
  draft TEXT NOT NULL CHECK (json_valid(draft) AND json_extract(draft,'$.kind') = kind),
  version INTEGER NOT NULL CHECK (version > 0),
  published_id TEXT,
  first_published TEXT,
  archived TEXT,
  updated TEXT NOT NULL,
  created TEXT NOT NULL,
  author TEXT,
  review TEXT,
  booking TEXT,
  UNIQUE(kind, slug),
  FOREIGN KEY (id,published_id) REFERENCES revisions(entry_id,id)
);
CREATE UNIQUE INDEX singletons ON entries(kind) WHERE kind IN ('HOME','TEMPLE','SITE_SETTINGS');
CREATE TABLE revisions (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id),
  num INTEGER NOT NULL,
  source TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created TEXT NOT NULL,
  author TEXT,
  UNIQUE(entry_id,id),
  UNIQUE(entry_id,num)
);
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  sha256 TEXT UNIQUE NOT NULL,
  detail TEXT NOT NULL CHECK(json_valid(detail)),
  version INTEGER NOT NULL,
  created TEXT NOT NULL
);
CREATE TABLE files (
  media_id TEXT NOT NULL REFERENCES media(id),
  variant TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  PRIMARY KEY(media_id,variant)
);
CREATE TABLE changes (
  id INTEGER PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created TEXT NOT NULL
);
