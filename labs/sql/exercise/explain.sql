-- TODO: この上に orders(status, created_at) の複合インデックスを作る CREATE INDEX を追加する
--       下の ANALYZE と EXPLAIN (ANALYZE, FORMAT JSON) はそのまま残す
ANALYZE orders;

EXPLAIN (ANALYZE, FORMAT JSON)
SELECT id, total
FROM orders
WHERE status = 'CANCELLED'
  AND created_at >= TIMESTAMPTZ '2030-01-01 00:00:00+00';
