-- 仅列出已删除节点的到期版本备份，不读取标题、正文或元数据。
WITH policy AS (
    SELECT statement_timestamp() - INTERVAL '30 days' AS cutoff
)
SELECT b.kb_id,
       b.node_id,
       b.id AS release_id,
       b.doc_id,
       b.deleted_at,
       p.cutoff
FROM public.node_release_backup AS b
CROSS JOIN policy AS p
WHERE b.deleted_at < p.cutoff
ORDER BY b.kb_id, b.deleted_at, b.id;
