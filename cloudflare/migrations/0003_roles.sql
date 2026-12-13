-- 既有及新增帳號預設為一般管理員。個別升權在各站獨立操作，不在版本庫記錄信箱。
ALTER TABLE editors ADD COLUMN role TEXT NOT NULL DEFAULT 'ADMIN' CHECK(role IN ('ADMIN','SUPERVISOR'));
ALTER TABLE editors ADD COLUMN updated TEXT;
ALTER TABLE editors ADD COLUMN created TEXT;
UPDATE editors SET updated=strftime('%Y-%m-%dT%H:%M:%fZ','now'),created=strftime('%Y-%m-%dT%H:%M:%fZ','now');
ALTER TABLE changes ADD COLUMN details TEXT;
CREATE INDEX changes_by_actor ON changes(actor,id);
