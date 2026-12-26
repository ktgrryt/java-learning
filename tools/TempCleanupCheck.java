package jq;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;

/** AIツールの作業フォルダだけが消え、ほかには触れないことを確かめる。 */
public final class TempCleanupCheck {

    private TempCleanupCheck() {
    }

    private static void ok(String label, boolean condition) {
        if (!condition) {
            throw new IllegalStateException("NG " + label);
        }
        System.out.println("OK  " + label);
    }

    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("jq-temp-cleanup-");
        try {
            removesOnlyTheTarget(Files.createDirectory(dir.resolve("a")));
            leavesALinkedDirectoryAlone(Files.createDirectory(dir.resolve("b")));
            System.out.println("起動時の片づけの検査: 合格");
        } finally {
            try (Stream<Path> all = Files.walk(dir)) {
                List<Path> paths = all.sorted(Comparator.reverseOrder()).toList();
                for (Path path : paths) {
                    Files.delete(path);
                }
            }
        }
    }

    private static void removesOnlyTheTarget(Path base) throws Exception {
        Path root = Files.createDirectory(base.resolve("app"));
        Path outside = Files.createDirectory(base.resolve("outside"));
        Path precious = Files.writeString(outside.resolve("precious.txt"), "x");
        Path progress = Files.writeString(root.resolve("progress.json"), "{}");
        Path similar = Files.createDirectory(root.resolve(".codex-tmp2"));

        TempCleanup.run(root);
        ok("無ければ何もしない", Files.exists(progress) && Files.exists(similar));

        Path target = root.resolve(TempCleanup.DIRECTORY);
        Files.createDirectories(target.resolve("deep/er"));
        Files.writeString(target.resolve("deep/er/file.txt"), "x");
        Files.writeString(target.resolve(".hidden"), "x");
        Files.createSymbolicLink(target.resolve("link-dir"), outside);
        Files.createSymbolicLink(target.resolve("link-file"), precious);

        TempCleanup.run(root);
        ok("中身ごと消える", Files.notExists(target));
        ok("中のリンクの先は残る", Files.exists(precious));
        ok("進捗と似た名前のフォルダは残る", Files.exists(progress) && Files.exists(similar));
    }

    private static void leavesALinkedDirectoryAlone(Path base) throws Exception {
        Path root = Files.createDirectory(base.resolve("app"));
        Path outside = Files.createDirectory(base.resolve("outside"));
        Path precious = Files.writeString(outside.resolve("precious.txt"), "x");
        Path link = Files.createSymbolicLink(root.resolve(TempCleanup.DIRECTORY), outside);

        TempCleanup.run(root);
        ok("フォルダ自体がリンクなら触らない", Files.isSymbolicLink(link) && Files.exists(precious));
    }
}
