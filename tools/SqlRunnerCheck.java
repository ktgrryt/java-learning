import jq.runner.SqlRunner;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/** SQL問題の実行役を、同梱のH2で実際に動かして検査する。 */
public final class SqlRunnerCheck {

    private static final String SETUP = """
            CREATE TABLE customers (id BIGINT PRIMARY KEY, name VARCHAR(20) NOT NULL);
            INSERT INTO customers VALUES (1, '山田'), (2, '佐藤');
            CREATE TABLE orders (id BIGINT PRIMARY KEY, customer_id BIGINT REFERENCES customers(id),
                                 total INTEGER CHECK (total >= 0));
            INSERT INTO orders VALUES (1, 1, 300), (2, 1, 500);
            """;

    /** 1件の検査。outは出力の全文、errorとhintは含まれていてほしい語（nullなら問わない）。 */
    private record Case(String name, boolean tryRun, String data, String sql, String after,
                        String out, String error, String hint) {
    }

    private SqlRunnerCheck() {
    }

    public static void main(String[] args) throws Exception {
        List<Case> cases = new ArrayList<>();
        cases.add(grade("見出しとNULL", "SELECT c.name, o.total FROM customers c "
                + "LEFT JOIN orders o ON o.customer_id = c.id ORDER BY c.id, o.id;", "",
                "name | total\n山田 | 300\n山田 | 500\n佐藤 | NULL"));
        cases.add(grade("0行", "SELECT id FROM orders WHERE total > 999;", "", "id\n（0行）"));
        cases.add(new Case("ケースごとのデータ", false, "INSERT INTO orders VALUES (3, 2, 900);",
                "SELECT MAX(total) AS m FROM orders;", "", "m\n900", null, null));
        cases.add(grade("制約の判定", "SELECT 1 AS x;", """
                -- 正しい行
                INSERT INTO orders VALUES (9, 1, 0);
                -- 同じ番号
                INSERT INTO orders VALUES (9, 1, 0);
                -- 居ない顧客
                INSERT INTO orders VALUES (10, 99, 0);
                -- マイナス
                INSERT INTO orders VALUES (11, 1, -1);
                -- 名前なし
                INSERT INTO customers VALUES (3, NULL);
                """, "正しい行 → 受け付けた\n同じ番号 → 拒否（PRIMARY KEY）\n居ない顧客 → 拒否（FOREIGN KEY）\n"
                + "マイナス → 拒否（CHECK）\n名前なし → 拒否（NOT NULL）"));
        String balance = "-- 合計\nSELECT SUM(total) AS s FROM orders;";
        cases.add(grade("COMMITした変更は見える", "BEGIN; UPDATE orders SET total = 0; COMMIT;", balance,
                "【合計】\ns\n0"));
        cases.add(grade("ROLLBACKした変更は見えない", "BEGIN; UPDATE orders SET total = 0; ROLLBACK;", balance,
                "【合計】\ns\n800"));
        cases.add(error("COMMIT忘れは不合格にする", "BEGIN; UPDATE orders SET total = 0;", balance, "BEGIN", "COMMIT"));
        cases.add(grade("文字列とコメントの中の;で切らない",
                "-- a; b\nSELECT 'x;y' AS s; /* ; */", "", "s\nx;y"));
        cases.add(new Case("件数の報告は試しに実行のときだけ", true, "", "UPDATE orders SET total = 1 WHERE id = 1;",
                "", "UPDATE: 1行を変更しました", null, null));
        cases.add(grade("実行計画を日本語にする", "EXPLAIN ANALYZE SELECT total FROM orders WHERE total > 400;", "",
                "orders: 全部の行を読む（読んだ行: 2）"));
        cases.add(error("何も書いていない", "-- まだ\n", "", "まだ書かれていません", null));
        cases.add(error("カンマの余り", "SELECT id,\nFROM orders;", "", "2行目の `FROM`", "カンマが余って"));
        cases.add(error("列の打ち間違い", "SELECT\n  totl FROM orders;", "", "列 `totl`", "つづり"));
        cases.add(error("表の打ち間違い", "SELECT id FROM order1;", "", "表 `order1`", "つづり"));
        cases.add(error("二重引用符", "SELECT id FROM customers WHERE name = \"山田\";", "", "山田", "一重引用符"));
        cases.add(error("GROUP BYに無い列", "SELECT customer_id, total, COUNT(*) AS c FROM orders GROUP BY customer_id;",
                "", "total", "GROUP BY"));
        cases.add(error("WHEREで合計", "SELECT customer_id FROM orders WHERE SUM(total) > 1 GROUP BY customer_id;",
                "", "SUM", "HAVING"));
        cases.add(error("どの表の列か決まらない", "SELECT id FROM customers c JOIN orders o ON o.customer_id = c.id;",
                "", "id", "別名"));
        cases.add(grade("スキーマ変更とインデックス作成は許可",
                "ALTER TABLE customers ADD COLUMN rank VARCHAR(20); "
                        + "UPDATE customers SET rank = 'A'; "
                        + "CREATE INDEX idx_cust_rank ON customers(rank); "
                        + "SELECT id, rank FROM customers ORDER BY id;",
                "", "id | rank\n1 | A\n2 | A"));
        cases.add(error("管理者専用のCREATE ALIASは拒否",
                "CREATE ALIAS evil FOR 'java.lang.System.getProperty';",
                "", "許可されていません", null));
        cases.add(error("管理者専用のFILE_READは拒否",
                "SELECT FILE_READ('/etc/passwd');",
                "", "許可されていません", null));

        SqlRunner runner = new SqlRunner(Path.of("content"));
        ExecutorService pool = Executors.newFixedThreadPool(4);
        List<Future<SqlRunner.Outcome>> futures = new ArrayList<>();
        for (Case c : cases) {
            futures.add(pool.submit(() -> c.tryRun()
                    ? runner.tryRun(SETUP, c.data(), c.sql())
                    : runner.run(SETUP, c.data(), c.sql(), c.after())));
        }
        int failures = 0;
        for (int i = 0; i < cases.size(); i++) {
            String problem = problem(cases.get(i), futures.get(i).get());
            if (!problem.isEmpty()) {
                failures++;
                System.err.println("✗ " + cases.get(i).name() + ": " + problem);
            }
        }
        pool.shutdown();
        if (failures > 0) {
            System.err.println(failures + "件の検査に失敗しました");
            System.exit(1);
        }
        System.out.println("SQLの実行役: " + cases.size() + "件すべて正常");
    }

    private static Case grade(String name, String sql, String after, String out) {
        return new Case(name, false, "", sql, after, out, null, null);
    }

    private static Case error(String name, String sql, String after, String error, String hint) {
        return new Case(name, false, "", sql, after, null, error, hint);
    }

    private static String problem(Case c, SqlRunner.Outcome outcome) {
        String out = outcome.run().stdout().strip();
        String err = outcome.run().stderr();
        if (c.out() != null && (!out.equals(c.out()) || !err.isBlank())) {
            return "期待した出力と違います\n期待:\n" + c.out() + "\n実際:\n" + out + "\nエラー: " + err;
        }
        if (c.error() != null && !err.contains(c.error())) {
            return "エラーに「" + c.error() + "」がありません: " + err + " / 出力: " + out;
        }
        if (c.hint() != null && !outcome.hint().contains(c.hint())) {
            return "ヒントに「" + c.hint() + "」がありません: " + outcome.hint();
        }
        return "";
    }
}
