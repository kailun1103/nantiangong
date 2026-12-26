-- 服務新增「節日與日期表」(schedule) 與「項目格子」(offerings)。
-- 舊資料補上空值：草稿與已發布版本的欄位一致，沒改過的服務才不會因為重存或重新排序而顯示「有未發布修改」。
-- 已經有的欄位不變（|| 以右邊為準）。
UPDATE "content_entries"
SET "draft_payload" = '{"schedule": null, "offerings": null}'::jsonb || "draft_payload"
WHERE "kind" = 'SERVICE' AND NOT ("draft_payload" ?& ARRAY['schedule', 'offerings']);

UPDATE "content_revisions" AS r
SET "payload" = '{"schedule": null, "offerings": null}'::jsonb || r."payload"
FROM "content_entries" AS e
WHERE e."id" = r."entry_id" AND e."kind" = 'SERVICE' AND NOT (r."payload" ?& ARRAY['schedule', 'offerings']);
