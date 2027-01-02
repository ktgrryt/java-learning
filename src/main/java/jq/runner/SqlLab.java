package jq.runner;

import jq.format.SqlText;
import jq.json.MiniJson;

import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 学習者のSQLを、メモリ上のH2で実行する子プロセスの入口。
 *
 * <p>{@link SqlRunner} が別JVMで起動する。サーバ本体で動かさないのは、終わらないSQLや
 * 大きすぎる結果からサーバを守るためで、{@link JavaRunner} と同じ考えである。</p>
 *
 * <p>標準入力でJSONを1つ受け取る。</p>
 * <ul>
 *   <li>{@code setup} … 表と、はじめから入っているデータを作るSQL</li>
 *   <li>{@code data} … このテストだけで足すデータ（無くてよい）</li>
 *   <li>{@code sql} … 学習者が書いたSQL</li>
 *   <li>{@code after} … 学習者のSQLのあとに流して、結果を確かめるSQL（無くてよい）</li>
 *   <li>{@code tryRun} … 「試しに実行」なら true。更新した件数なども表示する</li>
 * </ul>
 *
 * <p>{@code after} は<b>別の接続</b>で流す。学習者が {@code COMMIT} していない変更は、
 * 本物と同じように見えない。</p>
 */
public final class SqlLab {

    /**
     * 書き方と {@code NULL} の並び順をPostgreSQLに寄せる。
     * 名前を小文字で扱うのも、学習者の書いた名前がそのまま見えるようにするため。
     */
    static final String URL = "jdbc:h2:mem:lab;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;"
            + "DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=1000";

    /**
     * 学習者用の接続URL。{@code DB_CLOSE_DELAY} のような管理者専用オプションを含めず、
     * 学習者自身が所有する専用スキーマ {@code lab} で接続する。
     */
    private static final String LEARNER_URL = "jdbc:h2:mem:lab;LOCK_TIMEOUT=1000;SCHEMA=lab";
    private static final String ADMIN_USER = "jq_admin";
    private static final String LEARNER_USER = "learner";

    /** 1つの結果で表示する行数の上限。 */
    private static final int MAX_ROWS = 200;

    /** {@code EXPLAIN} の結果のうち、「どの表を、何を使って探すか」の部分。 */
    private static final Pattern PLAN_STEP = Pattern.compile(
            "(?:FROM|JOIN)\\s+\"(?:public|lab)\"\\.\"(\\w+)\"[^\\n]*\\n\\s*/\\*\\s*(?:public|lab)\\.([\\w.]+)"
                    + ".*?\\*/(?:\\s*/\\*\\s*scanCount:\\s*(\\d+)\\s*\\*/)?",
            Pattern.DOTALL);

    /** 1つの文と、それが始まる行（1始まり）。 */
    record Sentence(String sql, int line, String label) {
    }

    /** 学習者に見せるエラー。{@code hint} は無ければ空文字。 */
    static final class SqlProblem extends Exception {
        private static final long serialVersionUID = 1L;
        final String hint;

        SqlProblem(String message, String hint) {
            super(message);
            this.hint = hint;
        }
    }

    private SqlLab() {
    }

    public static void main(String[] args) throws Exception {
        PrintStream out = new PrintStream(System.out, true, StandardCharsets.UTF_8);
        PrintStream err = new PrintStream(System.err, true, StandardCharsets.UTF_8);
        Map<String, Object> in = MiniJson.parseObject(
                new String(System.in.readAllBytes(), StandardCharsets.UTF_8));
        try {
            run(in, out);
        } catch (SqlProblem e) {
            err.println(e.getMessage());
            if (!e.hint.isEmpty()) {
                err.println(SqlRunner.HINT_MARK + e.hint);
            }
            System.exit(1);
        }
        System.exit(0);
    }

    private static void run(Map<String, Object> in, PrintStream out) throws SQLException, SqlProblem {
        String after = MiniJson.str(in, "after", "");
        boolean tryRun = in.get("tryRun") == Boolean.TRUE;
        String adminPass = java.util.UUID.randomUUID().toString();
        // 学習者のSQLは非ADMINユーザーで実行する。ADMINのままだと H2 の CREATE ALIAS（任意Java実行）や
        // FILE_READ / FILE_WRITE / CSVWRITE / SCRIPT TO 等のホストファイル操作が通ってしまう。
        // 専用スキーマ lab の所有者にしておけば、教材の CREATE TABLE / ALTER TABLE / CREATE INDEX は
        // そのまま動きつつ、管理者専用機能はすべて H2 側で拒否される。
        try (Connection admin = DriverManager.getConnection(URL, ADMIN_USER, adminPass);
             Statement st = admin.createStatement()) {
            st.execute("CREATE USER " + LEARNER_USER + " PASSWORD ''");
            st.execute("CREATE SCHEMA lab AUTHORIZATION " + LEARNER_USER);
        }
        try (Connection learner = DriverManager.getConnection(LEARNER_URL, LEARNER_USER, "")) {
            try (Statement st = learner.createStatement()) {
                for (String key : List.of("setup", "data")) {
                    for (Sentence s : split(MiniJson.str(in, key, ""))) {
                        st.execute(s.sql());
                    }
                }
            }
            try (Connection admin = DriverManager.getConnection(URL, ADMIN_USER, adminPass);
                 Statement st = admin.createStatement()) {
                st.execute("ANALYZE");   // 実行計画が、いまのデータの量で決まるようにする
            }
            runLearner(learner, MiniJson.str(in, "sql", ""), tryRun, tryRun || after.isEmpty(), out);
            if (tryRun || after.isEmpty()) {
                return;
            }
        }
        try (Connection checker = DriverManager.getConnection(LEARNER_URL, LEARNER_USER, "")) {
            runChecks(checker, after, out);
        }
    }

    // ------------------------------------------------------------- 学習者のSQL

    private static void runLearner(Connection c, String sql, boolean tryRun, boolean show,
                                   PrintStream out) throws SqlProblem, SQLException {
        List<Sentence> sentences = split(sql);
        if (sentences.isEmpty()) {
            throw new SqlProblem("SQLがまだ書かれていません。", "`--` で始まる行はメモなので、実行されません。");
        }
        boolean first = true;
        for (Sentence s : sentences) {
            try (Statement st = c.createStatement()) {
                boolean query = st.execute(s.sql());
                if (!show) {
                    continue;
                }
                if (query) {
                    if (!first) {
                        out.println();
                    }
                    first = false;
                    printResult(st.getResultSet(), out);
                } else if (tryRun) {
                    first = false;
                    out.println(updateMessage(s.sql(), st.getUpdateCount()));
                }
            } catch (SQLException e) {
                throw explain(e, s);
            }
        }
        if (!c.getAutoCommit()) {
            if (tryRun) {
                out.println("（まだ COMMIT していないので、変更は確定していません）");
            } else {
                throw new SqlProblem("BEGIN したまま、終わっています。",
                        "最後に COMMIT（確定）か ROLLBACK（取り消し）を書きます。");
            }
        }
    }

    private static String updateMessage(String sql, int count) {
        String verb = sql.strip().split("\\s+", 2)[0].toUpperCase(java.util.Locale.ROOT);
        return switch (verb) {
            case "INSERT" -> "INSERT: " + count + "行を追加しました";
            case "UPDATE" -> "UPDATE: " + count + "行を変更しました";
            case "DELETE" -> "DELETE: " + count + "行を削除しました";
            default -> verb + ": 実行しました";
        };
    }

    // ------------------------------------------------------------- 確かめるSQL

    /**
     * 教材側の確かめるSQLを流す。直前の {@code -- …} を見出しにする。
     *
     * <p>追加や更新は「受け付けた／拒否した」だけを出す。制約を付ける問題で、
     * 決まりに反するデータが本当に断られるかを見るためである。</p>
     */
    private static void runChecks(Connection c, String after, PrintStream out) throws SQLException {
        for (Sentence s : split(after)) {
            try (Statement st = c.createStatement()) {
                if (st.execute(s.sql())) {
                    if (!s.label().isEmpty()) {
                        out.println("【" + s.label() + "】");
                    }
                    printResult(st.getResultSet(), out);
                } else if (!s.label().isEmpty()) {
                    out.println(s.label() + " → 受け付けた");
                }
            } catch (SQLException e) {
                String constraint = constraintName(e);
                out.println((s.label().isEmpty() ? "" : s.label() + " → ")
                        + (constraint.isEmpty() ? "エラー: " + firstLine(e) : "拒否（" + constraint + "）"));
            }
        }
    }

    // ------------------------------------------------------------- 結果の表示

    private static void printResult(ResultSet rs, PrintStream out) throws SQLException {
        ResultSetMetaData meta = rs.getMetaData();
        int columns = meta.getColumnCount();
        if (columns == 1 && meta.getColumnLabel(1).equals("PLAN")) {
            while (rs.next()) {
                printPlan(rs.getString(1), out);
            }
            return;
        }
        List<String> row = new ArrayList<>();
        for (int i = 1; i <= columns; i++) {
            row.add(meta.getColumnLabel(i));
        }
        out.println(String.join(" | ", row));
        int count = 0;
        while (rs.next()) {
            if (++count > MAX_ROWS) {
                out.println("（" + MAX_ROWS + "行を超えたので、ここまでにします）");
                return;
            }
            row.clear();
            for (int i = 1; i <= columns; i++) {
                String value = rs.getString(i);
                row.add(value == null ? "NULL" : value);
            }
            out.println(String.join(" | ", row));
        }
        if (count == 0) {
            out.println("（0行）");
        }
    }

    /**
     * 実行計画を「どの表を、どう探すか」だけに直して出す。
     *
     * <p>H2の計画は、書き直した長いSQLの中にコメントとして混ざっていて、はじめての人には
     * どこを見ればよいか分からない。</p>
     */
    private static void printPlan(String plan, PrintStream out) {
        Matcher m = PLAN_STEP.matcher(plan);
        boolean found = false;
        while (m.find()) {
            found = true;
            String how = m.group(2);
            String text = how.endsWith("tableScan") ? "全部の行を読む"
                    : how.startsWith("primary_key") || how.startsWith("PRIMARY_KEY") ? "主キーで探す"
                    : how.toUpperCase(java.util.Locale.ROOT).startsWith("CONSTRAINT_INDEX") ? "決まり（制約）のインデックスで探す"
                    : "インデックス " + how + " で探す";
            // scanCount は「もう行が無い」と分かるまで数えるので、読んだ行より1つ多い
            String scanned = m.group(3) == null ? ""
                    : "（読んだ行: " + Math.max(0, Integer.parseInt(m.group(3)) - 1) + "）";
            out.println(m.group(1) + ": " + text + scanned);
        }
        if (!found) {
            out.println(plan);
        }
    }

    // ------------------------------------------------------------- エラーの言い換え

    private static String constraintName(SQLException e) {
        return switch (e.getErrorCode()) {
            case 23505 -> firstLine(e).contains("PRIMARY KEY") || firstLine(e).contains("PRIMARY_KEY")
                    ? "PRIMARY KEY" : "UNIQUE";
            case 23502, 90081 -> "NOT NULL";
            case 23503, 23506 -> "FOREIGN KEY";
            case 23513, 23514 -> "CHECK";
            default -> "";
        };
    }

    private static String firstLine(SQLException e) {
        String message = e.getMessage();
        int end = message.indexOf('\n');
        return (end < 0 ? message : message.substring(0, end)).strip();
    }

    static SqlProblem explain(SQLException e, Sentence s) {
        String where = s.line() + "行目からのSQLでエラーになりました。\n";
        String constraint = constraintName(e);
        if (!constraint.isEmpty()) {
            return new SqlProblem(where + "表の決まり（" + constraint + "）に合わないので、断られました。",
                    e.getErrorCode() == 90081
                            ? "値が入っていない行が残っています。先に UPDATE で値を入れます。" : "");
        }
        String message = firstLine(e);
        String upper = s.sql().toUpperCase(java.util.Locale.ROOT);
        return switch (e.getErrorCode()) {
            case 42000, 42001 -> syntaxProblem(message, s);
            case 42122 -> {
                String name = quoted(message);
                yield new SqlProblem(where + "列 `" + name + "` が見つかりません。",
                        s.sql().contains("\"" + name + "\"")
                                ? "文字列は `'…'` のように、一重引用符で囲みます。二重引用符は、列や表の名前という意味になります。"
                                : "列の名前のつづりと、その表にある列かどうかを確かめます。");
            }
            case 42102, 42103, 42104 -> new SqlProblem(where + "表 `" + quoted(message) + "` が見つかりません。",
                    "表の名前のつづりを確かめます。");
            case 42101 -> new SqlProblem(where + "表 `" + quoted(message) + "` は、もうあります。", "");
            case 90016 -> new SqlProblem(where + "列 `" + quoted(message) + "` を、まとめたあとに出せません。",
                    "SELECT に書く列は、GROUP BY にも書くか、SUM や COUNT で包みます。");
            case 90054 -> new SqlProblem(where + "SUM や COUNT を、ここでは使えません。",
                    upper.contains("WHERE") ? "まとめたあとの値で絞るときは、WHERE ではなく HAVING を使います。" : "");
            case 90040 -> new SqlProblem(where + "この操作は練習用データベースでは許可されていません。",
                    "テーブル作成・変更・検索など、通常のSQL操作だけを実行できます。");
            case 90059 -> new SqlProblem(where + "列 `" + quoted(message) + "` が、どの表の列か決まりません。",
                    "2つの表に同じ名前の列があります。`o.id` のように、表の別名を付けます。");
            default -> new SqlProblem(where + message, "");
        };
    }

    /** H2は、分からなかった場所の前に {@code [*]} を入れて返す。それを行と語に直す。 */
    private static SqlProblem syntaxProblem(String message, Sentence s) {
        String marked = message.replace("\\000a", "\n");
        int at = marked.indexOf("[*]");
        String hint = "その語と1つ前の語を見ます。つづり、カンマの付け忘れや余り、語の順番を確かめます。";
        if (at < 0) {
            return new SqlProblem(s.line() + "行目からのSQLの書き方が違います。", hint);
        }
        int line = s.line() + (int) marked.substring(0, at).chars().filter(c -> c == '\n').count();
        Matcher word = Pattern.compile("^\\s*([\\w.]+|[^\\s\\w\"])").matcher(marked.substring(at + 3));
        if (!word.find()) {
            return new SqlProblem(line + "行目までのSQLが、途中で終わっています。",
                    "閉じかっこや、続きの語を書き忘れていないか確かめます。");
        }
        // 列を並べ終えたあとのカンマは、次の語の場所でエラーになる。1つ前を指して教える
        String before = SqlText.blankOutCommentsAndStrings(marked.substring(0, at)).stripTrailing();
        if (before.endsWith(",")) {
            hint = "`" + word.group(1) + "` の前のカンマが余っていないか確かめます。最後の列の後ろには、カンマを付けません。";
        }
        return new SqlProblem(line + "行目の `" + word.group(1) + "` のあたりで、SQLの書き方が違います。", hint);
    }

    private static String quoted(String message) {
        Matcher m = Pattern.compile("\"([^\"]+)\"").matcher(message);
        String name = m.find() ? m.group(1) : "";
        int dot = name.lastIndexOf('.');
        return dot >= 0 ? name.substring(dot + 1) : name;
    }

    // ------------------------------------------------------------- 文を分ける

    /**
     * {@code ;} でSQLを1文ずつに分ける。文字列とコメントの中の {@code ;} では分けない。
     *
     * <p>文の直前にある {@code -- …} は、その文の見出しとして持つ（{@code after} で使う）。</p>
     */
    static List<Sentence> split(String sql) {
        List<Sentence> result = new ArrayList<>();
        StringBuilder text = new StringBuilder();
        String label = "";
        int line = 1;
        int startLine = 0;
        int n = sql.length();
        for (int i = 0; i < n; i++) {
            char c = sql.charAt(i);
            char next = i + 1 < n ? sql.charAt(i + 1) : '\0';
            if (c == '-' && next == '-') {
                int end = sql.indexOf('\n', i);
                end = end < 0 ? n : end;
                if (startLine == 0) {
                    label = sql.substring(i + 2, end).strip();
                }
                i = end - 1;   // 改行は次の周で数える
                continue;
            }
            if (c == '/' && next == '*') {
                int end = sql.indexOf("*/", i + 2);
                end = end < 0 ? n : end + 2;
                for (int j = i; j < end; j++) {
                    if (sql.charAt(j) == '\n') {
                        line++;
                        text.append('\n');
                    }
                }
                i = end - 1;
                continue;
            }
            if (c == '\'' || c == '"') {
                if (startLine == 0) {
                    startLine = line;
                }
                int end = sql.indexOf(c, i + 1);
                end = end < 0 ? n - 1 : end;
                for (int j = i; j <= end; j++) {
                    if (sql.charAt(j) == '\n') {
                        line++;
                    }
                }
                text.append(sql, i, end + 1);
                i = end;
                continue;
            }
            if (c == ';') {
                if (startLine > 0) {
                    result.add(new Sentence(text.toString().strip(), startLine, label));
                }
                text.setLength(0);
                startLine = 0;
                label = "";
                continue;
            }
            if (c == '\n') {
                line++;
            }
            if (startLine == 0 && !Character.isWhitespace(c)) {
                startLine = line;
            }
            text.append(c);
        }
        if (startLine > 0) {
            result.add(new Sentence(text.toString().strip(), startLine, label));
        }
        return result;
    }
}
