package jq.runner;

import jq.content.RuntimeCheck;
import jq.content.RuntimeLabSpec;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * 実プロセスを伴うlabを、一時コピーと固定scriptの中だけで実行する。
 *
 * scriptは {@code JQ_CHECK<TAB>PASS|FAIL<TAB>id<TAB>message} を1項目1行で返す。
 * ポートとrun idはランナーが生成し、教材JSONや学習者の編集内容からコマンドを作らない。
 */
public final class RuntimeLabRunner {

    private static final Pattern SAFE_MESSAGE = Pattern.compile("[^\\r\\n\\t]{1,500}");
    private static final int REQUIREMENT_TIMEOUT_SECONDS = 5;
    // 能力の実測は数百msで終わるが、遅い環境で打ち切ると「使えるlabを環境不足にする」側へ
    // 誤るので、要件確認より長く待つ。
    private static final int CAPABILITY_PROBE_TIMEOUT_SECONDS = 20;
    private final ProjectRunner projectRunner = new ProjectRunner();

    public Result run(RuntimeLabSpec spec, Map<String, String> submittedFiles) {
        RequirementCheck requirements = checkRequirements(spec);
        if (!requirements.missing().isEmpty()) {
            return new Result(false, false, false, false, -1, "", false,
                    String.join("\n", requirements.missing()), 0, pendingChecks(spec));
        }

        int port;
        try {
            port = reserveLocalPort();
        } catch (IOException e) {
            return new Result(true, false, false, false, -1, "", false,
                    "localhostの空きポートを確保できません: " + e.getMessage(), 0,
                    pendingChecks(spec));
        }
        Map<String, String> environment = new HashMap<>(requirements.environment());
        environment.put("JQ_LAB_PORT", String.valueOf(port));
        environment.put("JQ_LAB_RUN_ID", "jq-" + UUID.randomUUID().toString().replace("-", ""));
        // appを起動したJDKと同じjava/javac/jcmd/jfrを固定scriptから使う。
        environment.put("PATH", jdkBin() + java.io.File.pathSeparator
                + System.getenv().getOrDefault("PATH", ""));
        ProjectRunner.Result execution = projectRunner.run(
                spec.workspace(), submittedFiles, environment);
        List<CheckResult> checks = parseChecks(spec, execution.output());
        boolean checksPass = checks.stream().allMatch(CheckResult::pass);
        boolean allPass = execution.started() && execution.allPass() && checksPass;
        return new Result(true, execution.started(), allPass, execution.timedOut(),
                execution.exitCode(), execution.output(), execution.truncated(), execution.error(),
                execution.durationMs(), checks);
    }

    private static RequirementCheck checkRequirements(RuntimeLabSpec spec) {
        List<String> missing = new ArrayList<>();
        boolean acceptsPodman = spec.requiredTools().contains("docker-or-podman");
        for (String tool : spec.requiredTools()) {
            if (tool.equals("docker-or-podman")) continue;
            if (tool.equals("jlink")) {
                // jlinkは在るだけでは足りない。JMODを同梱しない配布物や、配布物側の
                // module hashが合わない環境では縮小ランタイムを作れない。実際に作って確かめる。
                if (!canBuildRuntimeImage()) missing.add(toolHelp(tool));
                continue;
            }
            if (tool.equals("jfr")) {
                // jfr CLIが在るだけでは足りない。OpenJ9系の配布物はJVM側が設定つきの
                // 記録を作れず、labは必ず失敗する。短い記録を実際に取って確かめる。
                if (!commandWorks(List.of(jdkTool(tool), "help")) || !canRecordFlight()) {
                    missing.add(toolHelp(tool));
                }
                continue;
            }
            if (tool.equals("jpackage")) {
                // jpackageが在るだけでは足りない。プラットフォーム側の道具が欠けていると
                // 生成に失敗し、labは必ず落ちる。実際に最小のapp-imageを作って確かめる。
                if (!canBuildAppImage()) {
                    missing.add(toolHelp(tool));
                }
                continue;
            }
            List<String> command = switch (tool) {
                case "java", "javac", "jdeps", "jar" -> List.of(jdkTool(tool), "--version");
                case "jshell" -> List.of(jdkTool(tool), "--version");
                case "keytool" -> List.of(jdkTool(tool), "-help");
                // javapは--versionでも版を表示するが終了コードは0にならない。
                case "javap" -> List.of(jdkTool(tool), "-help");
                case "jcmd" -> List.of(jdkTool(tool), "-h");
                case "mvn", "gradle" -> List.of(tool, "--version");
                case "docker" -> List.of("docker", "version", "--format", "{{.Server.Version}}");
                default -> throw new IllegalArgumentException("未許可のruntime toolです: " + tool);
            };
            if (!commandWorks(command)) missing.add(toolHelp(tool));
        }
        if (!missing.isEmpty()) return new RequirementCheck(List.copyOf(missing), Map.of());

        List<String> candidates = new ArrayList<>();
        if (acceptsPodman) {
            for (String runtime : List.of("docker", "podman")) {
                if (containerRuntimeWorks(runtime)) candidates.add(runtime);
            }
            if (candidates.isEmpty()) {
                missing.add(toolHelp("docker-or-podman"));
                return new RequirementCheck(List.copyOf(missing), Map.of());
            }
        } else if (spec.requiredTools().contains("docker")) {
            candidates.add("docker");
        }

        String selectedRuntime = null;
        for (String candidate : candidates) {
            boolean hasAllImages = spec.requiredImages().stream()
                    .allMatch(image -> commandWorks(List.of(candidate, "image", "inspect", image)));
            if (hasAllImages) {
                selectedRuntime = candidate;
                break;
            }
        }
        if (!candidates.isEmpty() && selectedRuntime == null) {
            StringBuilder message = new StringBuilder("必要なcontainer imageがありません。");
            for (String image : spec.requiredImages()) {
                if (acceptsPodman) {
                    message.append(" Dockerなら `docker pull ").append(image)
                            .append("`、Podmanなら `podman pull ").append(image).append("`。");
                } else {
                    message.append(" 先に `docker pull ").append(image).append("`を実行してください。");
                }
            }
            missing.add(message.toString());
            return new RequirementCheck(List.copyOf(missing), Map.of());
        }
        Map<String, String> environment = selectedRuntime == null
                ? Map.of() : Map.of("JQ_CONTAINER_RUNTIME", selectedRuntime);
        return new RequirementCheck(List.of(), environment);
    }

    /**
     * コンテナ実行環境の応答を確かめるコマンド。
     *
     * <p>事前確認（{@link PreflightRunner}）と runtime-lab の両方から同じコマンドを呼ぶ。
     * rootless Podman では {@code version --format {{.Server.Version}}} が空や失敗になるため、
     * {@code podman info} を使う。</p>
     */
    static List<String> containerRuntimeCommand(String runtime) {
        return switch (runtime) {
            case "docker" -> List.of("docker", "version", "--format", "{{.Server.Version}}");
            case "podman" -> List.of("podman", "info", "--format", "{{.Host.OS}}");
            default -> throw new IllegalArgumentException("未許可のcontainer runtimeです: " + runtime);
        };
    }

    private static boolean containerRuntimeWorks(String runtime) {
        return switch (runtime) {
            case "docker", "podman" -> commandWorks(containerRuntimeCommand(runtime));
            default -> false;
        };
    }

    private static String jdkBin() {
        return Path.of(System.getProperty("java.home"), "bin").toString();
    }

    private static String jdkTool(String name) {
        Path candidate = Path.of(jdkBin(), name);
        return Files.isExecutable(candidate) ? candidate.toString() : name;
    }

    /** 同一JVM稼働中は配布物の jlink / jpackage 能力が変わらないため、実測結果を保持する。 */
    private static volatile Boolean cachedRuntimeImage;
    private static volatile Boolean cachedAppImage;

    /** 最小のimageを実際に作り、この配布物のjlinkが使えるかを確かめる（結果はキャッシュする）。 */
    private static boolean canBuildRuntimeImage() {
        Boolean cached = cachedRuntimeImage;
        if (cached != null) return cached;
        synchronized (RuntimeLabRunner.class) {
            if (cachedRuntimeImage != null) return cachedRuntimeImage;
            boolean result = probeRuntimeImage();
            cachedRuntimeImage = result;
            return result;
        }
    }

    private static boolean probeRuntimeImage() {
        Path probe;
        try {
            probe = Files.createTempDirectory("jq-jlink-probe-");
        } catch (IOException e) {
            return false;
        }
        try {
            // --module-pathを省くと、このJDKのjmodsが既定の探索先になる。
            return commandWorks(List.of(jdkTool("jlink"), "--add-modules", "java.base",
                    "--output", probe.resolve("image").toString()),
                    CAPABILITY_PROBE_TIMEOUT_SECONDS);
        } finally {
            deleteRecursively(probe);
        }
    }

    /**
     * 最小のapp-imageを実際に作り、この環境で{@code jpackage}が使えるかを確かめる（結果はキャッシュする）。
     *
     * <p>{@code jpackage}はプラットフォーム側の道具に依存するので、コマンドが在るだけでは
     * 判断できない。作れない環境ではlabが必ず落ちるため、要件確認の段で分離する。</p>
     */
    private static boolean canBuildAppImage() {
        Boolean cached = cachedAppImage;
        if (cached != null) return cached;
        synchronized (RuntimeLabRunner.class) {
            if (cachedAppImage != null) return cachedAppImage;
            boolean result = probeAppImage();
            cachedAppImage = result;
            return result;
        }
    }

    private static boolean probeAppImage() {
        Path probe;
        try {
            probe = Files.createTempDirectory("jq-jpackage-probe-");
        } catch (IOException e) {
            return false;
        }
        try {
            Path input = probe.resolve("input");
            Files.createDirectories(input);
            Path source = probe.resolve("Probe.java");
            Files.writeString(source,
                    "public class Probe { public static void main(String[] a) { } }");
            if (!commandWorks(List.of(jdkTool("javac"), "-d", input.toString(), source.toString()),
                    CAPABILITY_PROBE_TIMEOUT_SECONDS)) {
                return false;
            }
            Path jar = input.resolve("probe.jar");
            if (!commandWorks(List.of(jdkTool("jar"), "--create", "--file", jar.toString(),
                    "--main-class", "Probe", "-C", input.toString(), "."),
                    CAPABILITY_PROBE_TIMEOUT_SECONDS)) {
                return false;
            }
            return commandWorks(List.of(jdkTool("jpackage"), "--type", "app-image",
                    "--name", "Probe", "--input", input.toString(),
                    "--main-jar", "probe.jar", "--dest", probe.resolve("dist").toString()),
                    CAPABILITY_PROBE_TIMEOUT_SECONDS);
        } catch (IOException e) {
            return false;
        } finally {
            deleteRecursively(probe);
        }
    }

    /**
     * 短い記録を実際に作り、この配布物のJVMでJFRが使えるかを確かめる。
     *
     * 判定は {@link JdkCapability} に置いてある。<b>事前確認（`37-0`）と同じ実測を使う</b>ため。
     * 別々に測ると、事前確認は通るのにlabだけ環境不足になる食い違いが起きる。
     */
    private static boolean canRecordFlight() {
        return JdkCapability.canRecordFlight();
    }

    private static void deleteRecursively(Path directory) {
        try (java.util.stream.Stream<Path> paths = Files.walk(directory)) {
            for (Path path : paths.sorted(java.util.Comparator.reverseOrder()).toList()) {
                try {
                    Files.deleteIfExists(path);
                } catch (IOException ignored) {
                    // 消せなくても要件確認の結果は変わらない。一時領域はOSが後で回収する。
                }
            }
        } catch (IOException ignored) {
            // 同上
        }
    }

    private static boolean commandWorks(List<String> command) {
        return commandWorks(command, REQUIREMENT_TIMEOUT_SECONDS);
    }

    private static boolean commandWorks(List<String> command, int timeoutSeconds) {
        Process process;
        try {
            // 出力内容を使わない確認コマンドは DISCARD へ捨てる。読まずに waitFor すると
            // OSのパイプバッファを超えたときに子プロセスが詰まってタイムアウト誤判定になる。
            process = new ProcessBuilder(command)
                    .redirectErrorStream(true)
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .start();
        } catch (IOException e) {
            return false;
        }
        try {
            boolean ended = process.waitFor(timeoutSeconds, TimeUnit.SECONDS);
            if (!ended) process.destroyForcibly();
            return ended && process.exitValue() == 0;
        } catch (InterruptedException e) {
            process.destroyForcibly();
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private static String toolHelp(String tool) {
        return switch (tool) {
            case "java", "javac", "javap", "jdeps", "jar", "jcmd", "jshell", "keytool" -> "JDK 21の`"
                    + tool + "`を起動できません。JREではなくJDKをインストールし、PATHを確認してください。";
            case "jpackage" -> "このJDKと環境では`jpackage`で配布物を作れません。"
                    + "jpackageはプラットフォーム側の道具に依存するため、"
                    + "配布物を含まないJDKや、必要な道具が入っていない環境では作成できません。";
            case "jfr" -> "このJDKではJFRの記録を作れません。"
                    + "OpenJ9系の配布物では`-XX:StartFlightRecording`の設定指定に対応せず、"
                    + "受け付けても記録ファイルを作らないことがあります。"
                    + "HotSpot系のJDK 21以降で試してください。";
            case "jlink" -> "このJDKでは`jlink`で縮小ランタイムを作れません。"
                    + "JMODを同梱しない配布物や、配布物側のmodule hashが一致しない配布物では作成できません。"
                    + "別のJDKなら試せます。縮小ランタイムは任意課題なので、★や章クリアには影響しません。";
            case "mvn" -> "Mavenを起動できません。Maven 3.9以降をインストールしてください。";
            case "gradle" -> "Gradleを起動できません。GradleまたはWrapperを準備してください。";
            case "docker" -> "Docker daemonへ接続できません。Docker Desktop等を起動してください。";
            case "docker-or-podman" -> "Docker daemonまたはPodmanへ接続できません。"
                    + "Docker Desktop、Podman machine、またはrootless Podmanを起動してください。";
            default -> tool + "を起動できません。";
        };
    }

    private record RequirementCheck(List<String> missing, Map<String, String> environment) {
    }

    private static int reserveLocalPort() throws IOException {
        try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            return socket.getLocalPort();
        }
    }

    private static List<CheckResult> parseChecks(RuntimeLabSpec spec, String output) {
        Map<String, CheckResult> reported = new HashMap<>();
        for (String line : output.split("\\R")) {
            String[] parts = line.split("\\t", 4);
            if (parts.length != 4 || !parts[0].equals("JQ_CHECK")) continue;
            boolean pass;
            if (parts[1].equals("PASS")) pass = true;
            else if (parts[1].equals("FAIL")) pass = false;
            else continue;
            if (!parts[2].matches("[a-z0-9-]+") || !SAFE_MESSAGE.matcher(parts[3]).matches()) continue;
            // 重複報告は最後の成功で上書きさせず、不合格にする。
            if (reported.containsKey(parts[2])) {
                reported.put(parts[2], new CheckResult(parts[2], "検査結果が重複しています", false));
            } else {
                reported.put(parts[2], new CheckResult(parts[2], parts[3], pass));
            }
        }
        List<CheckResult> results = new ArrayList<>();
        for (RuntimeCheck expected : spec.checks()) {
            CheckResult actual = reported.get(expected.id());
            if (actual == null) {
                results.add(new CheckResult(expected.id(), expected.label() + "（結果が報告されませんでした）", false));
            } else {
                results.add(actual);
            }
        }
        return List.copyOf(results);
    }

    private static List<CheckResult> pendingChecks(RuntimeLabSpec spec) {
        return spec.checks().stream()
                .map(check -> new CheckResult(check.id(), check.label() + "（未実行）", false)).toList();
    }

    public record CheckResult(String id, String message, boolean pass) {
        public Map<String, Object> toJson() {
            return Map.of("id", id, "message", message, "pass", pass);
        }
    }

    public record Result(
            boolean available,
            boolean started,
            boolean allPass,
            boolean timedOut,
            int exitCode,
            String output,
            boolean truncated,
            String error,
            long durationMs,
            List<CheckResult> checks) {

        public Map<String, Object> toJson() {
            Map<String, Object> json = new LinkedHashMap<>();
            json.put("runtimeLab", true);
            json.put("available", available);
            json.put("started", started);
            json.put("allPass", allPass);
            json.put("timedOut", timedOut);
            json.put("exitCode", exitCode);
            json.put("output", output);
            json.put("truncated", truncated);
            json.put("error", error);
            json.put("durationMs", durationMs);
            json.put("checks", checks.stream().map(CheckResult::toJson).toList());
            json.put("passedCount", checks.stream().filter(CheckResult::pass).count());
            return json;
        }
    }
}
