-- booking：時段的後台內部說明（admin-spec §6 表單欄位）；只在後台顯示，不出現在公開 API
ALTER TABLE "appointment_slots" ADD COLUMN "internal_note" TEXT;
