import jq.content.ProjectFile;
import jq.content.ProjectSpec;
import jq.runner.ProjectRunner;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

/** project runnerの隔離、複数ファイル差し替え、失敗、timeoutを回帰検査する。 */
public final class ProjectRunnerCheck {

    private ProjectRunnerCheck() {
    }

    public static void main(String[] args) throws Exception {
        Path source = Files.createTempDirectory("jq-project-source-");
        try {
            write(source, "app/Main.txt", "starter\n");
            write(source, "reference/Main.txt", "completed\n");
            write(source, "verify.sh", """
                    set -eu
                    test ! -e reference/Main.txt
                    test "$(cat app/Main.txt)" = completed
                    printf 'project verification passed\\n'
                    """);
            write(source, "locale.sh", """
                    case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
                      *UTF-8*|*utf8*) ;;
                      *) echo "UTF-8のロケールで動いていません"; exit 1 ;;
                    esac
                    """);
            write(source, "jvm-options.sh", """
                    test -z "${JAVA_TOOL_OPTIONS:-}${_JAVA_OPTIONS:-}${JDK_JAVA_OPTIONS:-}" \\
                      || { echo "JVMの共通オプションが残っています"; exit 1; }
                    case "${MAVEN_OPTS:-}" in
                      *-Djq.check=1*-Djq.check=2*) ;;
                      *) echo "Mavenへ引き継いでいません: ${MAVEN_OPTS:-}"; exit 1 ;;
                    esac
                    """);
            write(source, "slow.sh", "sleep 3\n");
            write(source, "spawn.sh", """
                    (sleep 1; printf 'child survived' > "$1") &
                    """);
            write(source, "slow-spawn.sh", """
                    (sleep 2; printf 'child survived timeout' > "$1") &
                    sleep 4
                    """);

            ProjectFile editable = new ProjectFile(
                    "app/Main.txt", "text", "starter\n", true, "completed\n");
            ProjectSpec normal = new ProjectSpec(
                    "runner-check", source, List.of("reference"), List.of(editable),
                    List.of("/bin/sh", "verify.sh"), 5, 5, "Main.txtが完成していること");

            ProjectRunner runner = new ProjectRunner();
            ProjectRunner.Result passed = runner.run(normal, Map.of("app/Main.txt", "completed\n"));
            require(passed.started() && passed.allPass() && passed.exitCode() == 0,
                    "正しい提出が通りませんでした: " + passed);
            require(passed.output().contains("project verification passed"),
                    "検証出力を取得できませんでした");

            ProjectRunner.Result failed = runner.run(normal, Map.of("app/Main.txt", "wrong\n"));
            require(failed.started() && !failed.allPass() && failed.exitCode() != 0,
                    "誤った提出が不合格になりませんでした: " + failed);
            require(Files.readString(source.resolve("app/Main.txt")).equals("starter\n"),
                    "提出によって元labが変更されました");

            // LANGの無い環境からアプリを起動しても、日本語の出力が ???? にならないこと。
            ProjectSpec locale = new ProjectSpec(
                    "locale-check", source, List.of("reference"), List.of(editable),
                    List.of("/bin/sh", "locale.sh"), 5, 5, "UTF-8で動くこと");
            ProjectRunner.Result utf8 = runner.run(locale, Map.of("app/Main.txt", "completed\n"));
            require(utf8.started() && utf8.allPass(), "ロケールが引き継がれませんでした: " + utf8);

            // JAVA_TOOL_OPTIONS の「Picked up …」が採点の出力へ混ざらず、Mavenの設定は残ること。
            // 値は check-project-runner.sh が付ける。
            ProjectSpec jvmOptions = new ProjectSpec(
                    "jvm-options-check", source, List.of("reference"), List.of(editable),
                    List.of("/bin/sh", "jvm-options.sh"), 5, 5, "共通オプションを渡さないこと");
            ProjectRunner.Result cleaned = runner.run(jvmOptions, Map.of("app/Main.txt", "completed\n"));
            require(cleaned.allPass(), "JVMの共通オプションの扱いが違います: " + cleaned);

            try {
                runner.run(normal, Map.of("unknown.txt", "completed\n"));
                throw new AssertionError("許可されていないファイルが拒否されませんでした");
            } catch (IllegalArgumentException expected) {
                // expected
            }

            ProjectSpec slow = new ProjectSpec(
                    "timeout-check", source, List.of("reference"), List.of(editable),
                    List.of("/bin/sh", "slow.sh"), 1, 1, "時間内に終わること");
            ProjectRunner.Result timedOut = runner.run(slow, Map.of("app/Main.txt", "completed\n"));
            require(timedOut.started() && timedOut.timedOut() && !timedOut.allPass(),
                    "timeoutが検出されませんでした: " + timedOut);

            // コマンドが無いのは、学習者のコードの失敗ではない。「始められなかった」と返すこと。
            ProjectSpec missing = new ProjectSpec(
                    "missing-command-check", source, List.of("reference"), List.of(editable),
                    List.of("jq-no-such-command"), 5, 5, "起動できないと分かること");
            ProjectRunner.Result notStarted = runner.run(missing, Map.of("app/Main.txt", "completed\n"));
            require(!notStarted.started() && !notStarted.allPass() && !notStarted.error().isEmpty(),
                    "無いコマンドが「テストの失敗」になりました: " + notStarted);

            // 初めて動かすときだけ、部品の取得を見込んだ長い上限を使う。一度通れば普段の上限へ戻る。
            // コンパイルエラーなどですぐ失敗した回は、まだ取得が済んでいないので数えない。
            Path firstSource = Files.createTempDirectory("jq-project-first-run-");
            try {
                write(firstSource, "app/Main.txt", "starter\n");
                write(firstSource, "slow.sh", "sleep 3\n");
                ProjectSpec firstRun = new ProjectSpec(
                        "first-run-check", firstSource, List.of(), List.of(editable),
                        List.of("/bin/sh", "slow.sh"), 1, 20, "初回だけ長く待つこと");
                write(firstSource, "broken.sh", "exit 1\n");
                ProjectRunner.Result broken = runner.run(new ProjectSpec(
                        "first-run-broken", firstSource, List.of(), List.of(editable),
                        List.of("/bin/sh", "broken.sh"), 1, 20, "すぐ失敗すること"),
                        Map.of("app/Main.txt", "completed\n"));
                require(broken.started() && !broken.allPass(), "失敗する提出が通りました: " + broken);
                ProjectRunner.Result first = runner.run(firstRun, Map.of("app/Main.txt", "completed\n"));
                require(first.allPass() && !first.timedOut(),
                        "初回の長い上限が使われませんでした: " + first);
                ProjectRunner.Result second = runner.run(firstRun, Map.of("app/Main.txt", "completed\n"));
                require(second.timedOut(), "2回目も長い上限のままです: " + second);
            } finally {
                deleteRecursively(firstSource);
            }

            Path timeoutMarker = Files.createTempFile("jq-project-timeout-child-", ".marker");
            Files.delete(timeoutMarker);
            try {
                ProjectSpec slowSpawn = new ProjectSpec(
                        "timeout-child-cleanup-check", source, List.of("reference"), List.of(editable),
                        List.of("/bin/sh", "slow-spawn.sh", timeoutMarker.toString()), 1, 1,
                        "timeout後に子プロセスを残さないこと");
                ProjectRunner.Result timeoutWithChild = runner.run(
                        slowSpawn, Map.of("app/Main.txt", "completed\n"));
                require(timeoutWithChild.started() && timeoutWithChild.timedOut(),
                        "子プロセス検査用scriptがtimeoutしませんでした: " + timeoutWithChild);
                Thread.sleep(1_500);
                require(!Files.exists(timeoutMarker),
                        "timeout後も検証scriptの子プロセスが動作を続けています");
            } finally {
                Files.deleteIfExists(timeoutMarker);
            }

            Path marker = Files.createTempFile("jq-project-child-", ".marker");
            Files.delete(marker);
            try {
                ProjectSpec spawn = new ProjectSpec(
                        "child-cleanup-check", source, List.of("reference"), List.of(editable),
                        List.of("/bin/sh", "spawn.sh", marker.toString()), 5, 5, "子プロセスを残さないこと");
                ProjectRunner.Result spawned = runner.run(spawn, Map.of("app/Main.txt", "completed\n"));
                require(spawned.started() && spawned.allPass(),
                        "子プロセス検査用scriptが正常終了しませんでした: " + spawned);
                Thread.sleep(1_500);
                require(!Files.exists(marker),
                        "検証scriptの正常終了後も子プロセスが動作を続けています");
            } finally {
                Files.deleteIfExists(marker);
            }

            System.out.println("project runner: すべて合格");
        } finally {
            deleteRecursively(source);
        }
    }

    private static void write(Path root, String relative, String content) throws IOException {
        Path path = root.resolve(relative);
        Files.createDirectories(path.getParent());
        Files.writeString(path, content, StandardCharsets.UTF_8);
    }

    private static void deleteRecursively(Path directory) throws IOException {
        if (!Files.exists(directory)) return;
        try (Stream<Path> paths = Files.walk(directory)) {
            for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) {
                Files.deleteIfExists(path);
            }
        }
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
