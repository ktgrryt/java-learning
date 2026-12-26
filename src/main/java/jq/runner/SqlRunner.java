package jq.runner;

import jq.json.MiniJson;

import java.io.File;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

/**
 * 学習者のSQLを、同梱のH2（{@code content/lib/h2/}）で実行する。
 *
 * <p>1回ごとに新しいJVMとメモリ上の空のDBを使うので、前の実行の結果は残らない。
 * 時間・メモリ・出力の上限と、終わらないときの止め方は {@link JavaRunner} と同じ。</p>
 */
public final class SqlRunner {

    /** 子プロセスが、ヒントの行の先頭に付ける印。画面ではエラーと分けて見せる。 */
    static final String HINT_MARK = "ヒント: ";

    /**
     * 実行した結果。
     *
     * @param run  出力とエラー。ヒントの行は {@code stderr} から抜いてある
     * @param hint エラーの直し方（無ければ空文字）
     */
    public record Outcome(RunResult run, String hint) {
    }

    private final Path libDir;

    /** @param contentDir 教材のフォルダ。H2のjarは、この下の {@code lib/h2/} から読む */
    public SqlRunner(Path contentDir) {
        this.libDir = contentDir.resolve("lib").resolve("h2");
    }

    /** 採点しない「試しに実行」と、解説のサンプル。更新した件数なども表示する。 */
    public Outcome tryRun(String setup, String data, String sql) {
        return run(setup, data, sql, "", true);
    }

    /** 採点用の実行。{@code after} があれば、その結果だけを出力にする。 */
    public Outcome run(String setup, String data, String sql, String after) {
        return run(setup, data, sql, after, false);
    }

    private Outcome run(String setup, String data, String sql, String after, boolean tryRun) {
        Map<String, Object> request = new LinkedHashMap<>();
        request.put("setup", setup);
        request.put("data", data);
        request.put("sql", sql);
        request.put("after", after);
        request.put("tryRun", tryRun);

        String classPath = ownClasses() + File.pathSeparator + h2Jar();
        Path workDir;
        try {
            workDir = Files.createTempDirectory("jq-sql-");
        } catch (IOException e) {
            throw new UncheckedIOException("一時ディレクトリを作れません", e);
        }
        try {
            RunResult raw = JavaRunner.execute(classPath, SqlLab.class.getName(), workDir,
                    MiniJson.write(request), java.util.Set.of());
            String stderr = raw.stderr();
            int mark = stderr.lastIndexOf(HINT_MARK);
            String hint = mark < 0 ? "" : stderr.substring(mark + HINT_MARK.length()).strip();
            if (raw.timedOut()) {
                hint = "5秒以内に終わりませんでした。表をつなぐ条件（ON）を書き忘れて、行が増えすぎていないか確かめましょう。";
            }
            return new Outcome(new RunResult(raw.stdout(),
                    mark < 0 ? stderr : stderr.substring(0, mark).strip(),
                    raw.exitCode(), raw.timedOut(), raw.truncated()), hint);
        } finally {
            JavaRunner.deleteRecursively(workDir);
        }
    }

    private Path h2Jar() {
        try (Stream<Path> files = Files.list(libDir)) {
            List<Path> jars = files.filter(p -> p.getFileName().toString().endsWith(".jar")).toList();
            if (jars.size() == 1) {
                return jars.get(0).toAbsolutePath();
            }
            throw new IllegalStateException("content/lib/h2 には、H2のjarを1つだけ置いてください（いま "
                    + jars.size() + " 個）");
        } catch (IOException e) {
            throw new UncheckedIOException("練習用のデータベースが見つかりません: " + libDir, e);
        }
    }

    private static Path ownClasses() {
        try {
            return Path.of(SqlLab.class.getProtectionDomain().getCodeSource().getLocation().toURI())
                    .toAbsolutePath();
        } catch (URISyntaxException e) {
            throw new IllegalStateException("アプリのクラスの場所が分かりません", e);
        }
    }
}
