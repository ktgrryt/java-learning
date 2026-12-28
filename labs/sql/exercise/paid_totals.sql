-- TODO: 注文の無い顧客も0で残るよう LEFT JOIN にし、PAID の絞り込みを ON へ移し、COALESCE で NULL を 0 にする
SELECT c.name, SUM(o.total) AS paid_total
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'PAID'
GROUP BY c.id, c.name
ORDER BY c.name;
