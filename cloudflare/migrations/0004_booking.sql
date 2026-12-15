-- 私人預覽站的預約、時段與預約紀錄。只保存在預覽站測試送出的申請，不從原站匯入預約者資料。
-- 時間一律存 Date.toISOString() 的 UTC 字串（固定長度），可直接用字串比較先後。
-- 服務的預約設定沿用 entries.booking；service_id 對應其中的 serviceId。
-- 觸發器各寫在同一行：測試把整份檔案依行尾的分號切成多個 statement。
CREATE TABLE slots (
  id TEXT PRIMARY KEY,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 99),
  is_open INTEGER NOT NULL CHECK (is_open IN (0,1)),
  internal_note TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by TEXT,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  CHECK (ends_at > starts_at)
);
CREATE INDEX slots_by_start ON slots(starts_at);
CREATE TABLE slot_services (
  slot_id TEXT NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  service_id TEXT NOT NULL,
  PRIMARY KEY (slot_id, service_id)
);
CREATE INDEX slot_services_by_service ON slot_services(service_id);
CREATE TABLE appointments (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  service_id TEXT NOT NULL,
  slot_id TEXT NOT NULL REFERENCES slots(id),
  end_slot_id TEXT NOT NULL REFERENCES slots(id),
  participant_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  line_id TEXT,
  note TEXT,
  internal_note TEXT,
  status TEXT NOT NULL CHECK (status IN ('PENDING','CONFIRMED','COMPLETED','CANCELLED','REJECTED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  service_code TEXT NOT NULL,
  service_name TEXT NOT NULL,
  snapshot_starts_at TEXT NOT NULL,
  snapshot_ends_at TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  receipt TEXT NOT NULL CHECK (json_valid(receipt)),
  created TEXT NOT NULL,
  updated TEXT NOT NULL
);
CREATE INDEX appointments_by_slot ON appointments(slot_id);
CREATE INDEX appointments_by_service ON appointments(service_id);
CREATE INDEX appointments_by_created ON appointments(created);
-- 一筆預約占用一個或多個連續時段，名額依此計算（PENDING、CONFIRMED 才占名額）。終態保留原本的列作為紀錄。
CREATE TABLE holds (
  appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL REFERENCES slots(id),
  PRIMARY KEY (appointment_id, slot_id)
);
CREATE INDEX holds_by_slot ON holds(slot_id);
-- 預約時間軸：只記錄狀態、時段、服務差異與原因，不重複保存姓名電話。公開申請的 actor 為 NULL。
CREATE TABLE appointment_logs (
  id INTEGER PRIMARY KEY,
  appointment_id TEXT NOT NULL REFERENCES appointments(id),
  action TEXT NOT NULL CHECK (action IN ('CREATED','STATUS_CHANGED','RESCHEDULED','NOTE_UPDATED')),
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
CREATE INDEX appointment_logs_by_appointment ON appointment_logs(appointment_id, id);
-- 所有時段共用同一組接待資源，因此全域不得重疊（[starts_at, ends_at) 允許前後相接）。
CREATE TRIGGER slots_no_overlap_insert BEFORE INSERT ON slots WHEN EXISTS (SELECT 1 FROM slots WHERE starts_at < NEW.ends_at AND ends_at > NEW.starts_at) BEGIN SELECT RAISE(ABORT, 'SLOT_OVERLAP'); END;
CREATE TRIGGER slots_no_overlap_update BEFORE UPDATE OF starts_at, ends_at ON slots WHEN EXISTS (SELECT 1 FROM slots WHERE id <> NEW.id AND starts_at < NEW.ends_at AND ends_at > NEW.starts_at) BEGIN SELECT RAISE(ABORT, 'SLOT_OVERLAP'); END;
-- 名額不得低於目前占用數；占用時段時不得超過名額。D1 的 batch 是單一交易，同時搶最後一個名額只有一筆成功。
CREATE TRIGGER slots_capacity_floor BEFORE UPDATE OF capacity ON slots WHEN NEW.capacity < (SELECT COUNT(*) FROM holds h JOIN appointments a ON a.id = h.appointment_id WHERE h.slot_id = NEW.id AND a.status IN ('PENDING','CONFIRMED')) BEGIN SELECT RAISE(ABORT, 'CAPACITY_BELOW_ACTIVE'); END;
CREATE TRIGGER holds_capacity BEFORE INSERT ON holds WHEN (SELECT COUNT(*) FROM holds h JOIN appointments a ON a.id = h.appointment_id WHERE h.slot_id = NEW.slot_id AND h.appointment_id <> NEW.appointment_id AND a.status IN ('PENDING','CONFIRMED')) >= (SELECT capacity FROM slots WHERE id = NEW.slot_id) BEGIN SELECT RAISE(ABORT, 'SLOT_FULL'); END;
