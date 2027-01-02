package jq.runner;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** コマンドを専用のPOSIXプロセスグループで実行し、終了時にグループ全体を回収する。 */
final class ProcessGroupCommand {

    private static final String WRAPPER = """
            set -m
            child=
            cleanup() {
              # ふつうに終わったときは、グループにもう誰もいないので kill が失敗する。
              # そのときは待たずに抜ける（採点はケースの数だけここを通るので、0.05秒でも積み上がる）。
              if [ -n "$child" ] && kill -TERM -- "-$child" 2>/dev/null; then
                sleep 0.05
                kill -KILL -- "-$child" 2>/dev/null || true
              fi
            }
            trap cleanup EXIT
            trap 'exit 143' INT TERM
            "$@" &
            child=$!
            # set -m は専用プロセスグループを作るために必要だが、有効なままだと
            # bashがジョブの状態を `[1]+ Done "$@"` としてstderrへ出す。
            # 学習者にはそれが自分のコードの実行時エラーに見え、検証も失敗扱いになる。
            # プロセスグループはfork時に決まるので、ここで切ってもcleanupは効く。
            # wait自身の報告（`Killed: 9` など）も子のstderrではないので捨てる。
            set +m
            wait "$child" 2>/dev/null
            status=$?
            exit "$status"
            """;

    private ProcessGroupCommand() {
    }

    /** 引数をshell文字列へ展開せず、そのまま位置引数として安全に渡す。 */
    static List<String> wrap(List<String> command) {
        List<String> wrapped = new ArrayList<>(command.size() + 4);
        wrapped.add(Files.isExecutable(Path.of("/bin/bash")) ? "/bin/bash" : "bash");
        wrapped.add("-c");
        wrapped.add(WRAPPER);
        wrapped.add("jq-process-group-wrapper");
        wrapped.addAll(command);
        return wrapped;
    }
}
