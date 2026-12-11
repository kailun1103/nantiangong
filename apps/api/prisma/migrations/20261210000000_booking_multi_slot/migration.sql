-- booking：一筆預約可占一個或多個連續時段（例如以一小時為單位、可約多個小時）。
-- 名額改由 appointment_slot_holds 計算；appointments.slot_id 仍是第一個時段，end_slot_id 是最後一個時段。

-- 服務：是否允許連續預約多個時段（預設關閉，一筆只占一個時段）
ALTER TABLE "booking_services" ADD COLUMN "allow_multi_slot" BOOLEAN NOT NULL DEFAULT false;

-- 預約：最後一個時段。既有預約都只占一個時段，先補成與 slot_id 相同再設為必填
ALTER TABLE "appointments" ADD COLUMN "end_slot_id" UUID;
UPDATE "appointments" SET "end_slot_id" = "slot_id";
ALTER TABLE "appointments" ALTER COLUMN "end_slot_id" SET NOT NULL;
CREATE INDEX "appointments_end_slot_id_idx" ON "appointments"("end_slot_id");
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_end_slot_id_fkey" FOREIGN KEY ("end_slot_id") REFERENCES "appointment_slots"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- 預約占用的時段；既有預約各占自己的 slot_id（含終態，保留時段的預約紀錄）
CREATE TABLE "appointment_slot_holds" (
    "appointment_id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,

    CONSTRAINT "appointment_slot_holds_pkey" PRIMARY KEY ("appointment_id","slot_id")
);
CREATE INDEX "appointment_slot_holds_slot_id_idx" ON "appointment_slot_holds"("slot_id");
ALTER TABLE "appointment_slot_holds" ADD CONSTRAINT "appointment_slot_holds_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "appointment_slot_holds" ADD CONSTRAINT "appointment_slot_holds_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "appointment_slots"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
INSERT INTO "appointment_slot_holds" ("appointment_id", "slot_id") SELECT "id", "slot_id" FROM "appointments";

-- 預約紀錄：改期前後的最後一個時段；既有紀錄都是單一時段
ALTER TABLE "appointment_logs" ADD COLUMN "from_end_slot_id" UUID,
ADD COLUMN "to_end_slot_id" UUID;
UPDATE "appointment_logs" SET "from_end_slot_id" = "from_slot_id" WHERE "from_slot_id" IS NOT NULL;
UPDATE "appointment_logs" SET "to_end_slot_id" = "to_slot_id" WHERE "to_slot_id" IS NOT NULL;
ALTER TABLE "appointment_logs" ADD CONSTRAINT "appointment_logs_from_end_slot_id_fkey" FOREIGN KEY ("from_end_slot_id") REFERENCES "appointment_slots"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "appointment_logs" ADD CONSTRAINT "appointment_logs_to_end_slot_id_fkey" FOREIGN KEY ("to_end_slot_id") REFERENCES "appointment_slots"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
