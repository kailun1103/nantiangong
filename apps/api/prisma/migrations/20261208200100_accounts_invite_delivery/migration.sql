-- accounts：邀請／重設密碼信件的寄送結果（寄信在資料交易之外執行，完成後回寫）
CREATE TYPE "mail_delivery_status" AS ENUM ('PENDING', 'SENT', 'FAILED');

ALTER TABLE "auth_tokens"
  ADD COLUMN "delivery_status" "mail_delivery_status" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "delivery_attempted_at" TIMESTAMPTZ(3);
