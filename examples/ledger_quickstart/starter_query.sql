SELECT tier, SUM(amount) AS total_amount FROM Ledger WHERE amount > 0 GROUP BY tier ORDER BY total_amount DESC LIMIT 5;
