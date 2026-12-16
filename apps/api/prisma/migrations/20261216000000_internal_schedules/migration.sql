-- booking：內部行程（後台行事曆用，不公開）。與內部行程重疊的時間不能建立或移入時段（由 API 檢查）；
-- 既有時段不受影響。整天的行程存台北當日 00:00 到次日 00:00

-- CreateTable
CREATE TABLE "internal_schedules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" TEXT NOT NULL,
    "note" TEXT,
    "all_day" BOOLEAN NOT NULL DEFAULT false,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "internal_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "internal_schedules_starts_at_idx" ON "internal_schedules"("starts_at");

-- AddForeignKey
ALTER TABLE "internal_schedules" ADD CONSTRAINT "internal_schedules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Prisma schema 無法表達的限制：結束必須晚於開始
ALTER TABLE "internal_schedules"
  ADD CONSTRAINT "internal_schedules_time_range_check" CHECK ("ends_at" > "starts_at");
