import jq.content.SourceFile;
import jq.content.TestCase;
import jq.judge.CaseResult;
import jq.judge.Judge;
import jq.runner.CaseBatch;
import jq.runner.Diagnostic;
import jq.runner.ErrorTranslator;
import jq.runner.JavaRunner;
import jq.runner.RunResult;
import jq.runner.RunningProcesses;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/** JavaRunnerの入出力、コンパイルエラーのヒント、正常終了・timeout後の子プロセス回収を検査する。 */
public final class JavaRunnerCheck {

    private JavaRunnerCheck() {
    }

    public static void main(String[] args) throws Exception {
        standardInputStillWorks();
        wrapperAddsNothingToStderr();
        importHintNamesThePackage();
        intermediateErrorHintsWork();
        judgeMismatchDiagnosticsWork();
        stackTraceKeepsTheLearnersLine();
        normalExitCleansUpChild();
        timeoutCleansUpChild();
        entryPointIsTheOuterClass();
        onlyIndependentCasesRunTogether();
        caseBatchKeepsTheOrder();
        // 以後の起動を断る状態になるので、必ず最後に行う
        appShutdownStopsRunningCode();
        System.out.println("java runner（入出力・import忘れと中級エラーのヒント・出力ズレ診断・自分の行が残るstack trace・子プロセス回収・"
                + "起動するクラスの見分け・同時に走らせてよいケースの見分け・アプリ終了時の停止）"
                + ": すべて合格");
    }

    /**
     * import を書き忘れたときのヒントが、書き足す1行をそのまま示すことを確かめる。
     *
     * <p>教材は「その道具を初めて使う問題」ではひな形に import を書かない
     * （`docs/guide.md`「道具の import は、初めて使う問題では書かない」）。忘れたときに
     * 最初に返るのがこのヒントなので、ここが汎用の「つづりを確かめましょう」に戻ると、
     * 学習者は import が足りないことに気づけない。
     */
    private static void importHintNamesThePackage() throws Exception {
        requireHint("""
                public class Main {
                    public static void main(String[] args) {
                        Scanner sc = new Scanner(System.in);
                        System.out.println(sc.nextInt());
                    }
                }
                """, "import java.util.Scanner;", "Scanner の import 忘れ");

        // 静的メソッド呼び出しの import 忘れは、javacから「シンボル: 変数 Files」として届く。
        // メッセージの種別（クラス／変数）で判定すると、この形を取りこぼす。
        requireHint("""
                import java.nio.file.Path;

                public class Main {
                    public static void main(String[] args) throws Exception {
                        Files.writeString(Path.of("memo.txt"), "x");
                    }
                }
                """, "import java.nio.file.Files;", "Files の import 忘れ（変数として報告される形）");

        // 自作クラスの書き忘れに import を勧めてはいけない（JDKに同名のクラスが無い）
        requireNoHint("""
                public class Main {
                    public static void main(String[] args) {
                        Dog dog = new Dog();
                        System.out.println(dog);
                    }
                }
                """, "import", "自作クラスの書き忘れ");
    }

    /** 中級・モダンJavaで頻出するコンパイルエラー・実行時例外に日本語ヒントが付くことを確かめる。 */
    private static void intermediateErrorHintsWork() {
        requireHint("""
                import java.util.List;
                public class Main {
                    public static void main(String[] args) {
                        int total = 0;
                        List.of(1, 2, 3).forEach(n -> total += n);
                        System.out.println(total);
                    }
                }
                """, "実質的 final", "ラムダ内の実質的final違反");

        requireHint("""
                public class Main {
                    public static void main(String[] args) {
                        int x = 1;
                        String s = switch (x) {
                            case 1 -> "one";
                        };
                        System.out.println(s);
                    }
                }
                """, "網羅", "switch式の網羅性不足");

        require(ErrorTranslator.forRuntimeError("java.time.format.DateTimeParseException: Text '2026/01/01'")
                .contains("DateTimeFormatter"), "DateTimeParseException のヒントが返りません");
        require(ErrorTranslator.forRuntimeError("java.nio.file.NoSuchFileException: missing.txt")
                .contains("ファイルが見つかりません"), "NoSuchFileException のヒントが返りません");
        require(ErrorTranslator.forRuntimeError("java.lang.IllegalArgumentException: negative")
                .contains("引数"), "IllegalArgumentException のヒントが返りません");
        printfHintsNameTheMistake();
    }

    /** printf の書式の間違いを、本物の例外で確かめる（例外の名前は IllegalArgumentException を含まない）。 */
    private static void printfHintsNameTheMistake() {
        requireFormatHint("%d", 3.0, "型が合っていません");
        requireFormatHint("%.1f", 3, "型が合っていません");
        requireFormatHint("%d %d", 3, "値が足りません");
        requireFormatHint("100%", 3, "`%%`");
        requireFormatHint("%.2d", 3, "小数点以下の桁数");
    }

    private static void requireFormatHint(String format, Object value, String expected) {
        try {
            String.format(format, value);
        } catch (java.util.IllegalFormatException e) {
            String hint = ErrorTranslator.forRuntimeError("Exception in thread \"main\" " + e);
            require(hint.contains(expected), "書式 " + format + " のヒントが「" + expected + "」を案内していません: " + hint);
            return;
        }
        throw new AssertionError("書式 " + format + " が例外になりません（検査の前提が崩れています）");
    }

    /** 出力不一致の自動診断（全角スペース・全角記号・大小文字・空白・改行・空出力）を確かめる。 */
    private static void judgeMismatchDiagnosticsWork() {
        requireMismatchHint("Hello, Java!", "", "何も出力されていません", "空出力");
        requireMismatchHint("Hello Java", "Hello\u3000Java", "全角スペース", "全角スペース混入");
        requireMismatchHint("price: 100", "price： 100", "全角と半角", "全角記号混入");
        requireMismatchHint("Hello, Java!", "hello, java!", "大文字と小文字", "大文字小文字違い");
        requireMismatchHint("a b c", "a  b c", "スペースの数や位置", "連続スペース違い");
        requireMismatchHint("a\nb", "ab", "改行の位置", "改行不足");
        // ロジックの全く違う出力には余計な推測ヒントを出さない
        CaseResult unrelated = Judge.judge(
                new TestCase("別値", "", "42", false),
                new RunResult("99\n", "", 0, false, false));
        require(!unrelated.pass() && unrelated.hint().isEmpty(),
                "無関係な出力不一致に誤ったヒントが付いています: " + unrelated.hint());
    }

    private static void requireMismatchHint(String expected, String actual, String want, String what) {
        CaseResult result = Judge.judge(
                new TestCase(what, "", expected, false),
                new RunResult(actual, "", 0, false, false));
        require(!result.pass() && result.hint().contains(want),
                what + "の診断ヒントに `" + want + "` が含まれません: " + result.hint());
    }

    private static void requireHint(String source, String expected, String what) {
        List<String> hints = compileErrorHints(source);
        require(hints.stream().anyMatch(hint -> hint.contains(expected)),
                what + "のヒントが `" + expected + "` を案内していません: " + hints);
    }

    private static void requireNoHint(String source, String unexpected, String what) {
        List<String> hints = compileErrorHints(source);
        require(hints.stream().noneMatch(hint -> hint.contains(unexpected)),
                what + "のヒントに `" + unexpected + "` が混ざっています: " + hints);
    }

    /** わざとコンパイルに失敗させて、診断に付いたヒントだけを取り出す。 */
    private static List<String> compileErrorHints(String source) {
        JavaRunner runner = new JavaRunner();
        try (JavaRunner.Compiled compiled = runner.compile(source)) {
            require(!compiled.success(), "コンパイルが失敗する想定のコードが通りました");
            return compiled.diagnostics().stream().map(Diagnostic::hint).toList();
        }
    }

    /**
     * 実行wrapperが自分の出力をstderrへ混ぜないことを確かめる。
     *
     * <p>プロセスグループを作るための {@code set -m} を有効なままにすると、bashが
     * {@code [1]+ Done "$@"} をstderrへ出す。正常なコードが実行時エラーに見え、
     * 検証も全サンプルを失敗と判定するので、正常終了・stderr出力・異常終了の
     * どれでもwrapper由来の行が混ざらないことを固定する。
     */
    private static void wrapperAddsNothingToStderr() throws Exception {
        assertStderr("""
                public class Main {
                    public static void main(String[] args) {
                        System.out.println("ok");
                    }
                }
                """, "", 0, "正常終了したコードのstderrにwrapperの出力が混ざっています");

        // 学習者のstderrはそのまま届く必要がある（wrapperが捨ててはいけない）
        assertStderr("""
                public class Main {
                    public static void main(String[] args) {
                        System.err.println("learner stderr");
                    }
                }
                """, "learner stderr", 0, "コードが書いたstderrが届いていません");

        assertStderr("""
                public class Main {
                    public static void main(String[] args) {
                        System.exit(3);
                    }
                }
                """, "", 3, "異常終了したコードのstderrにwrapperの出力が混ざっています");
    }

    /**
     * JDKの中で投げられた例外でも、stack traceに<b>学習者自身の行</b>が残ることを確かめる。
     *
     * <p>{@code at} 行は3本までに刈り込んでいる。上から順に3本残す作りだと、
     * {@code Integer.parseInt("abc")} のように {@code java.base} の行が先に並ぶ例外で
     * {@code at Main.main(Main.java:N)} が押し出され、<b>いちばん知りたい行が画面から消える</b>。
     * 第5章（{@code ch64}）は「最初に出てくる自分のファイルの行を探す」ことを教えているので、
     * ここが戻ると教材の言うとおりに読めなくなる（2026-08-19に「試しに実行」で発覚）。
     */
    private static void stackTraceKeepsTheLearnersLine() throws Exception {
        String source = """
                public class Main {
                    public static void main(String[] args) {
                        System.out.println(Integer.parseInt("abc"));
                    }
                }
                """;
        JavaRunner runner = new JavaRunner();
        try (JavaRunner.Compiled compiled = runner.compile(source)) {
            require(compiled.success(), "stack trace検査用コードをコンパイルできませんでした: "
                    + compiled.diagnostics());
            RunResult result = runner.run(compiled, "");
            String stderr = result.stderr();
            require(stderr.contains("NumberFormatException"),
                    "例外の名前が出ていません: " + stderr);
            require(stderr.contains("at Main.main(Main.java:"),
                    "学習者自身の行（at Main.main）が刈り込まれています: " + stderr);
        }
    }

    private static void assertStderr(String source, String expectedStderr,
                                     int expectedExitCode, String message) throws Exception {
        JavaRunner runner = new JavaRunner();
        try (JavaRunner.Compiled compiled = runner.compile(source)) {
            require(compiled.success(), "stderr検査用コードをコンパイルできませんでした: "
                    + compiled.diagnostics());
            RunResult result = runner.run(compiled, "");
            require(!result.timedOut(), "stderr検査用コードがtimeoutしました: " + result);
            require(result.exitCode() == expectedExitCode,
                    "終了コードが " + expectedExitCode + " ではありません: " + result);
            require(result.stderr().strip().equals(expectedStderr),
                    message + ": " + result.stderr());
        }
    }

    private static void standardInputStillWorks() throws Exception {
        String source = """
                import java.util.Scanner;

                public class Main {
                    public static void main(String[] args) {
                        System.out.println(new Scanner(System.in).nextLine());
                    }
                }
                """;
        JavaRunner runner = new JavaRunner();
        try (JavaRunner.Compiled compiled = runner.compile(source)) {
            require(compiled.success(), "標準入力検査用コードをコンパイルできませんでした: "
                    + compiled.diagnostics());
            RunResult result = runner.run(compiled, "stdin through wrapper");
            require(!result.timedOut() && result.exitCode() == 0
                            && result.stdout().contains("stdin through wrapper"),
                    "プロセスグループ経由で標準入力を渡せませんでした: " + result);
        }
    }

    private static void normalExitCleansUpChild() throws Exception {
        Path marker = Files.createTempFile("jq-java-child-", ".marker");
        Files.delete(marker);
        String markerLiteral = marker.toString().replace("\\", "\\\\").replace("\"", "\\\"");
        String source = """
                import java.nio.file.Path;

                public class Main {
                    public static void main(String[] args) throws Exception {
                        String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
                        Process child = new ProcessBuilder(
                                java, "-cp", System.getProperty("java.class.path"),
                                "Sleeper", "%s").start();
                    }
                }

                class Sleeper {
                    public static void main(String[] args) throws Exception {
                        Thread.sleep(1_000);
                        java.nio.file.Files.writeString(Path.of(args[0]), "child survived");
                    }
                }
                """.formatted(markerLiteral);

        try {
            JavaRunner runner = new JavaRunner();
            try (JavaRunner.Compiled compiled = runner.compile(source)) {
                require(compiled.success(), "子プロセス検査用コードをコンパイルできませんでした: "
                        + compiled.diagnostics());
                RunResult result = runner.run(compiled, "");
                require(!result.timedOut() && result.exitCode() == 0,
                        "親プロセスが正常終了しませんでした: " + result);
            }
            Thread.sleep(1_500);
            require(!Files.exists(marker),
                    "親が正常終了したあとも子Javaプロセスが動作を続けています");
        } finally {
            Files.deleteIfExists(marker);
        }
    }

    private static void timeoutCleansUpChild() throws Exception {
        Path marker = Files.createTempFile("jq-java-timeout-child-", ".marker");
        Files.delete(marker);
        String markerLiteral = marker.toString().replace("\\", "\\\\").replace("\"", "\\\"");
        String source = """
                import java.nio.file.Path;

                public class Main {
                    public static void main(String[] args) throws Exception {
                        String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
                        new ProcessBuilder(
                                java, "-cp", System.getProperty("java.class.path"),
                                "DelayedWriter", "%s").start();
                        Thread.sleep(10_000);
                    }
                }

                class DelayedWriter {
                    public static void main(String[] args) throws Exception {
                        Thread.sleep(5_500);
                        java.nio.file.Files.writeString(Path.of(args[0]), "child survived timeout");
                    }
                }
                """.formatted(markerLiteral);

        try {
            JavaRunner runner = new JavaRunner();
            try (JavaRunner.Compiled compiled = runner.compile(source)) {
                require(compiled.success(), "timeout検査用コードをコンパイルできませんでした: "
                        + compiled.diagnostics());
                RunResult result = runner.run(compiled, "");
                require(result.timedOut(), "親Javaプロセスがtimeoutしませんでした: " + result);
            }
            Thread.sleep(1_000);
            require(!Files.exists(marker),
                    "timeout後も子Javaプロセスが動作を続けています");
        } finally {
            Files.deleteIfExists(marker);
        }
    }

    /** 入れ子の public な型や package 宣言があっても、main を持つ外側のクラスを起動する。 */
    private static void entryPointIsTheOuterClass() throws Exception {
        String main = "public static void main(String[] args) { System.out.println(\"entry ok\"); }";
        requireEntry("class Main { public static class Node { int v; } " + main + " }", "入れ子の public class");
        requireEntry("class Main { public enum Color { RED } " + main + " }", "入れ子の public enum");
        requireEntry("public enum Color { RED }\nclass Main { " + main + " }", "mainを持たない public な型");
        requireEntry("package com.example;\npublic class Main { " + main + " }", "package 宣言");
        requireEntry("class Helper { }\nclass Main { " + main + " }", "public が無いコード");
        requireEntry("class Main { " + main + " }\nclass Tail { static class In { "
                + "static void main(String[] a) { } } }", "入れ子の型にある main");
    }

    private static void requireEntry(String source, String what) throws Exception {
        JavaRunner runner = new JavaRunner();
        try (JavaRunner.Compiled compiled = runner.compile(source)) {
            require(compiled.success(), what + "のコードをコンパイルできませんでした: " + compiled.diagnostics());
            RunResult result = runner.run(compiled, "");
            require(result.exitCode() == 0 && result.stdout().contains("entry ok"),
                    what + "のコードを起動できませんでした（" + compiled.mainClass() + "）: " + result);
        }
    }

    /**
     * ケースを同時に走らせるのは、入力から出力を計算するだけのコードに限る。
     *
     * <p>ケースどうしは作業フォルダを共有し、時間を測るコードは混み具合で結果が変わる。ここが緩むと
     * 「正しい答えが、たまに不合格になる」という、いちばん気づきにくい壊れ方をする。</p>
     */
    private static void onlyIndependentCasesRunTogether() {
        for (String plain : new String[] {
                "import java.util.*; class Main { Scanner sc = new Scanner(System.in); }",
                "import java.util.stream.Collectors; import java.io.BufferedReader; class Main { }",
                "import java.time.*; import java.time.format.DateTimeFormatter; class Main { LocalDate d = LocalDate.of(2026, 1, 1); RuntimeException e; }",
                "class Main { // Thread と Files の話\n String s = \"java.nio.file.Files Thread\"; }"}) {
            require(CaseBatch.independent(plain, List.of()), "同時に走らせてよいコードです: " + plain);
        }
        for (String shared : new String[] {
                "import java.nio.file.*; class Main { }",
                "class Main { java.nio.file.Path p; }",
                "import java.io.*; class Main { void a() throws IOException { new FileWriter(\"a\"); } }",
                "import java.io.*; class Main { void a() throws IOException { new PrintWriter(\"a\"); } }",
                "import java.util.*; class Main { void a() throws Exception { new Formatter(\"a\"); } }",
                "import java.util.concurrent.*; class Main { }",
                "class Main { void a() { Thread.ofVirtual(); } }",
                "class Main { long a = System.nanoTime(); }",
                "import java.time.*; class Main { Object a = LocalDate.now(); }",
                "import java.time.*; class Main { long a = Clock.systemUTC().millis(); }",
                "import java.util.*; class Main { Object a = new Date(); }",
                "import java.util.*; class Main { Object a = Calendar.getInstance(); }",
                "import java.net.http.*; class Main { }",
                "import java.sql.*; class Main { }",
                "import module java.base; class Main { }",
                "class Main { void a() throws Exception { Runtime.getRuntime().exec(\"a\"); } }"}) {
            require(!CaseBatch.independent(shared, List.of()), "順番に走らせるべきコードです: " + shared);
        }
        require(!CaseBatch.independent("class Main { }", List.of(
                        new SourceFile("Lib.java", "class Lib { Thread t; }"))),
                "同梱ライブラリがスレッドを使うなら、順番に走らせます");
    }

    /** 終わった順ではなく番号の順に返し、失敗があっても全部終わってから、若い番号の例外を投げる。 */
    private static void caseBatchKeepsTheOrder() {
        List<Integer> results = CaseBatch.run(6, true, i -> {
            pause(60 - i * 10);
            return i;
        });
        require(results.equals(List.of(0, 1, 2, 3, 4, 5)), "結果の順番が変わっています: " + results);

        AtomicInteger finished = new AtomicInteger();
        try {
            CaseBatch.run(5, true, i -> {
                pause(20);
                finished.incrementAndGet();
                if (i == 1 || i == 3) throw new IllegalStateException("case " + i);
                return i;
            });
            throw new AssertionError("ケースの失敗が呼んだ側に届いていません");
        } catch (IllegalStateException e) {
            require("case 1".equals(e.getMessage()), "先の番号の失敗を伝えていません: " + e.getMessage());
        }
        int done = finished.get();
        // 1コアの機械では順番に走るので、失敗したところで止まる
        require(done == 5 || Runtime.getRuntime().availableProcessors() < 4,
                "走っているケースを残したまま戻っています: " + done);
    }

    private static void pause(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /**
     * アプリが終わるとき、実行中のコードも止める。5秒の制限を数えているのはアプリ自身なので、
     * 残すと無限ループがCPUを使い切ったまま動き続ける。
     */
    private static void appShutdownStopsRunningCode() throws Exception {
        Path marker = Files.createTempFile("jq-java-shutdown-", ".marker");
        Files.delete(marker);
        String source = """
                public class Main {
                    public static void main(String[] args) throws Exception {
                        java.nio.file.Path marker = java.nio.file.Path.of("%s");
                        while (true) {
                            java.nio.file.Files.writeString(marker, "alive");
                            Thread.sleep(50);
                        }
                    }
                }
                """.formatted(marker.toString().replace("\\", "\\\\"));
        try {
            JavaRunner runner = new JavaRunner();
            try (JavaRunner.Compiled compiled = runner.compile(source)) {
                require(compiled.success(), "終了検査用コードをコンパイルできませんでした: " + compiled.diagnostics());
                Thread request = new Thread(() -> runner.run(compiled, ""));
                request.start();
                for (int i = 0; i < 80 && !Files.exists(marker); i++) Thread.sleep(50);
                require(Files.exists(marker), "終了検査用コードが動き始めませんでした");
                RunningProcesses.stopAll();
                Files.deleteIfExists(marker);
                Thread.sleep(500);
                require(!Files.exists(marker), "アプリの終了後も、実行中のコードが動き続けています");
                request.join();
            }
        } finally {
            Files.deleteIfExists(marker);
        }
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
