import jq.content.Chapter;
import jq.content.ContentLoader;
import jq.content.Curriculum;
import jq.content.Lesson;
import jq.content.Task;
import jq.json.MiniJson;
import jq.progress.ProgressStore;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** required:falseが章クリア・★・出題順の分母にも、★の数そのものにも入らないことを回帰検査する。 */
public final class OptionalTaskCheck {
    public static void main(String[] args) throws Exception {
        Curriculum curriculum = new ContentLoader(Path.of("content")).load();
        Lesson lesson = curriculum.lesson("62-5").orElseThrow();
        Task nativeTask = lesson.tasks().stream()
                .filter(Task::isOptional)
                .filter(Task::isRuntimeLab)
                .findFirst()
                .orElseThrow();
        require(nativeTask.isRuntimeLab(), "任意課題がNative runtime-labではありません");
        require(nativeTask.label().equals("任意発展"), "任意課題の表示ラベルが不正です");
        require(lesson.taskKeys().stream().noneMatch(key -> key.endsWith("#" + nativeTask.id())),
                "任意課題がレッスン必須キーへ混入しています");
        require(curriculum.taskOrder().stream().noneMatch(ref ->
                        ref.lessonId().equals("62-5") && ref.taskId().equals(nativeTask.id())),
                "任意課題が必須出題順へ混入しています");

        Chapter chapter = curriculum.chapterOf("62-5");
        Set<String> requiredCleared = new HashSet<>();
        for (Lesson chapterLesson : chapter.lessons()) requiredCleared.addAll(chapterLesson.taskKeys());
        require(curriculum.isChapterCleared(chapter, requiredCleared),
                "必須問題だけを解いてもQuarkus章をクリアできません");
        require(curriculum.clearedCount(chapter, requiredCleared) == curriculum.taskCount(chapter),
                "任意課題が章の問題数へ混入しています");
        starCountIgnoresOptionalTasks(curriculum, List.of("62-5#" + nativeTask.id(), "1-1#999"));
        System.out.println("optional task: すべて合格");
    }

    /**
     * ★の数は、画面の★・カフェの解放条件・完走の表示が同じものを見る。任意課題や、教材の改訂で
     * 無くなった問題の記録まで数えると、★が総数を超えたり、必須問題が残っているのに完走と出たりする。
     *
     * @param extraKeys ★にならない記録（任意課題と、いまの教材に無い問題）
     */
    private static void starCountIgnoresOptionalTasks(Curriculum curriculum, List<String> extraKeys)
            throws Exception {
        List<String> starKeys = new ArrayList<>(curriculum.starKeys());
        require(starKeys.size() == curriculum.totalTaskCount(), "★のキーの数が、★の総数と違います");
        require(starKeys.stream().noneMatch(extraKeys::contains), "★のキーに任意課題が混ざっています");

        Map<String, Object> all = progressWith(curriculum, starKeys, extraKeys);
        require(stars(all) == curriculum.totalTaskCount(),
                "全部終えた人の★が総数と違います: " + stars(all));
        Map<String, Object> oneLeft = progressWith(
                curriculum, starKeys.subList(0, starKeys.size() - 1), extraKeys);
        require(stars(oneLeft) == curriculum.totalTaskCount() - 1,
                "必須問題が1問残っているのに、任意課題のぶんで★が埋まっています: " + stars(oneLeft));

        // 2号店が開くのは★4から。必須3問と任意課題では開かない
        require(storeLimit(progressWith(curriculum, starKeys.subList(0, 3), extraKeys)) == 1,
                "任意課題のぶんで、カフェの解放条件が早く満たされています");
        require(storeLimit(progressWith(curriculum, starKeys.subList(0, 4), List.of())) > 1,
                "必須問題を4問終えても2号店が開きません（検査の前提が崩れています）");
    }

    /** 渡した問題を終えた人の、画面へ渡す進捗。 */
    private static Map<String, Object> progressWith(
            Curriculum curriculum, List<String> starKeys, List<String> extraKeys) throws Exception {
        Path dir = Files.createTempDirectory("jq-optional-");
        Path file = dir.resolve("progress.json");
        try {
            ProgressStore progress = new ProgressStore(file, curriculum.starKeys());
            starKeys.forEach(progress::markCleared);
            extraKeys.forEach(progress::markCleared);
            progress.flushNow();
            // 読み直したあとも同じ数になること（読み込みの途中でも★を数えるため）
            return MiniJson.asObj(new ProgressStore(file, curriculum.starKeys())
                    .toClientJson(new ProgressStore.CafeLearningProgress(0, 0)));
        } finally {
            Files.deleteIfExists(file);
            Files.deleteIfExists(dir);
        }
    }

    private static int stars(Map<String, Object> progress) {
        return MiniJson.intOf(progress, "starCount", -1);
    }

    private static int storeLimit(Map<String, Object> progress) {
        return MiniJson.intOf(MiniJson.obj(progress, "cafe"), "storeLimit", -1);
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
