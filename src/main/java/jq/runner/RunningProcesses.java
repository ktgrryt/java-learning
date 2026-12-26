package jq.runner;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * いま動いている学習者のコードを覚えておき、アプリの終了時にまとめて止める。
 *
 * <p>5秒の時間制限を数えているのは、このアプリのスレッドである。アプリが先に終わると
 * <b>数える人がいなくなり</b>、無限ループのコードはCPUを使い切ったまま動き続ける。
 * 画面も消えているので、利用者は何が動いているのかに気づけない。</p>
 */
public final class RunningProcesses {

    /** 終了要求を送ってから、強制終了へ切り替えるまでの猶予。 */
    private static final long GRACE_MS = 2_000L;

    /** 動いているプロセス -> その作業ディレクトリ */
    private static final Map<Process, Path> RUNNING = new LinkedHashMap<>();
    private static boolean closing;

    private RunningProcesses() {
    }

    /**
     * プロセスを起動して覚える。終わったら {@link #finished} を呼ぶこと。
     *
     * <p>起動と記録を同じ錠の中で行う。分けると、その隙間に終了処理が走ったときに
     * 記録に無いプロセスが1つ残る。</p>
     */
    static synchronized Process start(ProcessBuilder builder, Path workDir) throws IOException {
        if (closing) {
            throw new IOException("アプリを終了しているところです");
        }
        Process process = builder.start();
        RUNNING.put(process, workDir);
        return process;
    }

    static synchronized void finished(Process process) {
        RUNNING.remove(process);
    }

    /** 動いているものを全部止め、作業ディレクトリも片付ける。以後の起動は断る。 */
    public static void stopAll() {
        Map<Process, Path> targets;
        synchronized (RunningProcesses.class) {
            closing = true;
            targets = new LinkedHashMap<>(RUNNING);
        }
        // wrapperへTERMを送ると、EXIT trapが子孫のプロセスグループごと止める（ProcessGroupCommand）
        List<Process> processes = new ArrayList<>(targets.keySet());
        processes.forEach(Process::destroy);
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(GRACE_MS);
        for (Process process : processes) {
            try {
                process.waitFor(Math.max(0, deadline - System.nanoTime()), TimeUnit.NANOSECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            if (process.isAlive()) {
                process.destroyForcibly();
            }
        }
        // ふだんは実行を頼んだスレッドが消すが、JVMの終了に間に合うとは限らない
        targets.values().forEach(JavaRunner::deleteRecursively);
    }
}
