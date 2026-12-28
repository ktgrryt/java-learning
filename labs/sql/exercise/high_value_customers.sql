-- TODO: PAID の合計が 1000 以上の顧客だけを HAVING で絞り、合計の大きい順・名前順に並べる
SELECT c.name, COALESCE(SUM(o.total), 0) AS paid_total
FROM customers c
LEFT JOIN orders o
  ON o.customer_id = c.id
 AND o.status = 'PAID'
GROUP BY c.id, c.name
ORDER BY c.name;
