package jq.runner;

import java.util.List;
import java.util.Map;

/**
 * 起動した人の環境にある「すべてのJVMに効くオプション」を、子プロセスへ渡さないための道具。
 *
 * <p>{@code JAVA_TOOL_OPTIONS} などがあると、JVMは起動のたびに「Picked up JAVA_TOOL_OPTIONS: …」と
 * 書く。監視ツールや社内の証明書の設定が入ったPCでは、この行が学習者のエラー欄へ混ざり、
 * 出力を文字で比べる演習では<b>正しい答えが不合格になる</b>（{@code 50-2} と {@code 51-3} で起きた）。
 */
final class JvmOptions {

    private static final List<String> NAMES =
            List.of("JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "JDK_JAVA_OPTIONS");

    private JvmOptions() {
    }

    static void remove(Map<String, String> environment) {
        NAMES.forEach(environment::remove);
    }

    /**
     * 取り除いて、Mavenにだけ引き継ぐ。proxyや証明書の指定が入っていることがあり、
     * ただ消すと、ライブラリを取得できなくなる。
     */
    static void moveToMaven(Map<String, String> environment) {
        StringBuilder options = new StringBuilder(environment.getOrDefault("MAVEN_OPTS", ""));
        for (String name : NAMES) {
            String value = environment.remove(name);
            if (value != null && !value.isBlank()) {
                options.append(options.isEmpty() ? "" : " ").append(value.strip());
            }
        }
        if (!options.isEmpty()) {
            environment.put("MAVEN_OPTS", options.toString());
        }
    }
}
