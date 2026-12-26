package jq;

import java.io.IOException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;

/**
 * AIツールの作業フォルダ（{@value #DIRECTORY}）を、起動時に取り除く。
 *
 * <ul>
 *   <li><b>消すのはアプリのフォルダ直下の、この名前の1つだけ。</b>開発中も起動すると消えるので、
 *       残したいものを置かないこと</li>
 *   <li><b>シンボリックリンクはたどらない。</b>中にあればリンクだけを消し、リンク先には触れない。
 *       フォルダ自体がリンクなら何もしない</li>
 *   <li><b>失敗しても起動は止めない。</b>消せなかったファイルは飛ばして残りを消し、
 *       次の起動でまた試す</li>
 * </ul>
 */
final class TempCleanup {

    static final String DIRECTORY = ".codex-tmp";

    private TempCleanup() {
    }

    /** @param projectRoot content/ と web/ があることを確かめたあとのアプリのフォルダ */
    static void run(Path projectRoot) {
        Path target = projectRoot.resolve(DIRECTORY);
        if (!Files.isDirectory(target, LinkOption.NOFOLLOW_LINKS)) {
            return;
        }
        try {
            // walkFileTree は既定でリンクをたどらない（リンクは visitFile に来る）
            Files.walkFileTree(target, new SimpleFileVisitor<>() {
                @Override
                public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) {
                    return delete(file);
                }

                @Override
                public FileVisitResult visitFileFailed(Path file, IOException e) {
                    return FileVisitResult.CONTINUE;
                }

                @Override
                public FileVisitResult postVisitDirectory(Path dir, IOException e) {
                    return delete(dir);
                }
            });
        } catch (IOException | RuntimeException e) {
            // 次の起動でまた試す
        }
    }

    private static FileVisitResult delete(Path path) {
        try {
            Files.delete(path);
        } catch (IOException e) {
            // 1件消せなくても、残りは消す
        }
        return FileVisitResult.CONTINUE;
    }
}
