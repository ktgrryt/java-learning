package jq.runner;

import jq.content.PreflightCheck;

import java.util.List;

/**
 * 事前確認・ランタイム確認の子プロセス出力パイプ処理と Podman 判定コマンドの一致を回帰検査する。
 */
public final class RunnerPipeCheck {

    private RunnerPipeCheck() {
    }

    public static void main(String[] args) {
        // 1. パイプバッファ（通常64KB）を大きく超える約200KBの出力を出すコマンドでも
        //    デッドロックせず時間内に終了し、先頭の版を読み取れること。
        PreflightCheck noisy = new PreflightCheck(
                "noisy", "tool", "大量出力ツール", true, "java", "21", 0, "対処");
        List<String> command = List.of("/bin/sh", "-c",
                "echo 'tool 21.0.12'; i=0; while [ $i -lt 4000 ]; do "
                        + "echo '01234567890123456789012345678901234567890123456789'; i=$((i+1)); done");
        PreflightRunner.CheckResult result = PreflightRunner.runTool(noisy, command);
        require(result.pass(), "大量出力する確認コマンドで失敗・タイムアウトしました: " + result);
        require(result.summary().contains("21.0.12"),
                "先頭の版を読み取れませんでした: " + result.summary());

        // 2. Podman の確認コマンドは rootless 環境でも動作する podman info であること。
        List<String> podmanCmd = RuntimeLabRunner.containerRuntimeCommand("podman");
        require(podmanCmd.equals(List.of("podman", "info", "--format", "{{.Host.OS}}")),
                "Podman の確認コマンドが期待と異なります: " + podmanCmd);

        System.out.println("runner pipe & podman check: すべて合格");
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
