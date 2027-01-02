package jq.runner;

import jq.content.SourceFile;
import jq.format.JavaText;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.IntFunction;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 1回の採点に含まれる複数のケースを、できるときだけ同時に走らせる。
 *
 * <p>1ケースごとにJVMを1つ起動するので、順番に走らせるとケースの数だけ待たされる
 * （6ケースなら起動も6回ぶん。無限ループなら5秒の制限が6回で30秒）。結果の並びは
 * 変わらないので、画面に出るものは順番に走らせたときと同じである。</p>
 */
public final class CaseBatch {

    /**
     * 同時に走らせるケースの数（アプリ全体で）。CPUの半分までにして、画面と、走っている
     * コード自身の時間を圧迫しない。2コア以下の機械では1になり、これまでどおり順番に走る。
     */
    private static final int WORKERS =
            Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() / 2));

    private static final ExecutorService POOL = Executors.newFixedThreadPool(WORKERS, task -> {
        Thread thread = new Thread(task, "jq-case");
        thread.setDaemon(true);
        return thread;
    });

    /** 標準入力から標準出力への計算にしか使わないパッケージ。ここに無いものを使うコードは順番に走らせる。 */
    private static final Set<String> PLAIN_PACKAGES = Set.of(
            "java.io", "java.lang", "java.lang.annotation", "java.lang.reflect", "java.math",
            "java.nio.charset", "java.text", "java.time", "java.time.format", "java.time.temporal",
            "java.util", "java.util.function", "java.util.regex", "java.util.stream");

    private static final Pattern PACKAGE =
            Pattern.compile("\\b(?:java|javax|jdk|sun|com\\.sun)(?:\\.[a-z_][a-z0-9_]*)+");

    /**
     * 上のパッケージの中でも、ファイル・時刻・スレッド・ほかのプロセスに触れるもの。
     * ケースどうしは作業フォルダを共有していて、時間を測るコードは混み具合で結果が変わる。
     */
    private static final Pattern SHARED_OR_TIMED = Pattern.compile(
            "\\b(?:File\\w*|RandomAccessFile|PrintWriter|PrintStream|Formatter|Timer|Thread\\w*|"
            + "Process\\w*|Runtime|nanoTime|currentTimeMillis|now|Clock|Date|Calendar|sleep|"
            + "parallel\\w*|forName|getResource\\w*|ClassLoader)\\b");

    private CaseBatch() {
    }

    /** ケースどうしが影響し合わないと言い切れるコードか。分からないものは false（順番に走らせる）。 */
    public static boolean independent(String code, List<SourceFile> libSources) {
        if (!isPlain(code)) {
            return false;
        }
        for (SourceFile lib : libSources) {
            if (!isPlain(lib.content())) {
                return false;
            }
        }
        return true;
    }

    private static boolean isPlain(String source) {
        String code = JavaText.blankOutCommentsAndStrings(source);
        if (SHARED_OR_TIMED.matcher(code).find()) {
            return false;
        }
        Matcher used = PACKAGE.matcher(code);
        while (used.find()) {
            if (!PLAIN_PACKAGES.contains(used.group())) {
                return false;
            }
        }
        return true;
    }

    /**
     * {@code 0}〜{@code count - 1} 番を走らせ、番号の順に結果を返す。
     *
     * <p>失敗したものがあっても全部終わるのを待ち、いちばん若い番号の例外を投げる。先に戻ると、
     * まだ走っているケースの足元で、呼んだ側が作業フォルダを消してしまう。</p>
     */
    public static <T> List<T> run(int count, boolean independent, IntFunction<T> one) {
        List<T> results = new ArrayList<>(count);
        if (!independent || WORKERS == 1 || count < 2) {
            for (int i = 0; i < count; i++) {
                results.add(one.apply(i));
            }
            return results;
        }
        List<Future<T>> running = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            int index = i;
            running.add(POOL.submit(() -> one.apply(index)));
        }
        Throwable failure = null;
        boolean interrupted = false;
        for (Future<T> future : running) {
            while (true) {
                try {
                    results.add(future.get());
                } catch (ExecutionException e) {
                    failure = failure == null ? e.getCause() : failure;
                } catch (InterruptedException e) {
                    interrupted = true;
                    continue;
                }
                break;
            }
        }
        if (interrupted) {
            Thread.currentThread().interrupt();
        }
        if (failure instanceof Error error) {
            throw error;
        }
        if (failure != null) {
            throw (RuntimeException) failure;   // IntFunction は検査例外を投げられない
        }
        return results;
    }
}
