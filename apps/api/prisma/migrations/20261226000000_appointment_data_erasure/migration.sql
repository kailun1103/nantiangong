-- 預約個資清除：滿三年自動清除，或應民眾要求由管理員提前刪除。
-- 清除後保留服務、時間與狀態供統計；personal_data_erased_at 記錄清除時間。
ALTER TYPE "appointment_log_action" ADD VALUE 'DATA_ERASED';
ALTER TABLE "appointments" ADD COLUMN "personal_data_erased_at" TIMESTAMPTZ(3);
