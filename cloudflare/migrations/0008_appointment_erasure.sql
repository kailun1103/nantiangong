-- 預約個資清除：erased_at 記錄清除時間（滿三年自動清除，或由管理員提前刪除）。
-- appointment_logs 的 action 有 CHECK，SQLite 不能直接修改，因此重建資料表並搬移既有紀錄。
ALTER TABLE appointments ADD COLUMN erased_at TEXT;
CREATE TABLE appointment_logs_new (
  id INTEGER PRIMARY KEY,
  appointment_id TEXT NOT NULL REFERENCES appointments(id),
  action TEXT NOT NULL CHECK (action IN ('CREATED','STATUS_CHANGED','RESCHEDULED','NOTE_UPDATED','DATA_ERASED')),
  actor TEXT,
  from_status TEXT,
  to_status TEXT,
  from_slot TEXT,
  to_slot TEXT,
  from_end_slot TEXT,
  to_end_slot TEXT,
  from_service TEXT,
  to_service TEXT,
  reason TEXT,
  created TEXT NOT NULL
);
INSERT INTO appointment_logs_new(id,appointment_id,action,actor,from_status,to_status,from_slot,to_slot,from_end_slot,to_end_slot,from_service,to_service,reason,created)
  SELECT id,appointment_id,action,actor,from_status,to_status,from_slot,to_slot,from_end_slot,to_end_slot,from_service,to_service,reason,created FROM appointment_logs;
DROP TABLE appointment_logs;
ALTER TABLE appointment_logs_new RENAME TO appointment_logs;
CREATE INDEX appointment_logs_by_appointment ON appointment_logs(appointment_id, id);
