-- 服務新增「節日與日期表」(schedule) 與「項目格子」(offerings)：舊資料補上空值，
-- 沒改過的服務才不會因為重存而顯示「有未發布修改」。json_insert 只補缺少的欄位，已經有的不變。
UPDATE entries
SET draft = json_insert(draft, '$.schedule', json('null'), '$.offerings', json('null'))
WHERE kind = 'SERVICE' AND (json_type(draft, '$.schedule') IS NULL OR json_type(draft, '$.offerings') IS NULL);

UPDATE revisions
SET payload = json_insert(payload, '$.schedule', json('null'), '$.offerings', json('null'))
WHERE entry_id IN (SELECT id FROM entries WHERE kind = 'SERVICE')
  AND (json_type(payload, '$.schedule') IS NULL OR json_type(payload, '$.offerings') IS NULL);
