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

/**
 * 教材の問題はすべて必須で、★が1つずつ付くこと。★の数が、いまの教材にある問題だけを数えること。
 *
 * <p>以前は「任意の問題」があり、★・章クリア・復習・報酬のどれにも入らなかった。利用者には
 * 解く理由が分からず、数え方も複雑になったのでやめた（2027-01-01）。また増えないように、
 * {@code required} を書いた教材を {@link ContentLoader} が断ることまでここで見る。</p>
 */
public final class StarCountCheck {
    /** 教材の改訂で無くなった問題の記録。62-5#2 は、以前あった Native Image の任意問題。 */
    private static final List<String> RETIRED_KEYS = List.of("62-5#2", "1-1#999");

    public static void main(String[] args) throws Exception {
        Curriculum curriculum = new ContentLoader(Path.of("content")).load();
        everyTaskHasStar(curriculum);
        starCountIgnoresRetiredTasks(curriculum);
        addedTasksKeepReward(curriculum);
        requiredIsRejected();
        System.out.println("star count: すべて合格（★" + curriculum.totalTaskCount() + "）");
    }

    /** ★の一覧が「全問題＋概念レッスン」とぴったり同じであること。 */
    private static void everyTaskHasStar(Curriculum curriculum) {
        Set<String> expected = new HashSet<>();
        curriculum.chapters().forEach(chapter -> {
            for (Lesson lesson : chapter.lessons()) {
                if (lesson.concept()) expected.add(lesson.conceptKey());
                for (Task task : lesson.tasks()) expected.add(Lesson.taskKey(lesson.id(), task.id()));
            }
        });
        Set<String> stars = new HashSet<>(curriculum.starKeys());
        require(stars.equals(expected), "★の付かない問題か、教材に無い★があります: " + difference(stars, expected));
        require(stars.size() == curriculum.totalTaskCount(), "★のキーの数が、★の総数と違います");
    }

    private static Set<String> difference(Set<String> a, Set<String> b) {
        Set<String> only = new HashSet<>(a);
        only.removeAll(b);
        Set<String> other = new HashSet<>(b);
        other.removeAll(a);
        only.addAll(other);
        return only;
    }

    /**
     * ★の数は、画面の★・カフェの解放条件・完走の表示が同じものを見る。教材の改訂で無くなった問題の
     * 記録まで数えると、★が総数を超えたり、まだ解いていない問題があるのに完走と出たりする。
     */
    private static void starCountIgnoresRetiredTasks(Curriculum curriculum) throws Exception {
        List<String> starKeys = new ArrayList<>(curriculum.starKeys());
        require(starKeys.stream().noneMatch(RETIRED_KEYS::contains), "★のキーに、教材に無い問題が混ざっています");

        Map<String, Object> all = progressWith(curriculum, starKeys, RETIRED_KEYS);
        require(stars(all) == curriculum.totalTaskCount(),
                "全部終えた人の★が総数と違います: " + stars(all));
        Map<String, Object> oneLeft = progressWith(
                curriculum, starKeys.subList(0, starKeys.size() - 1), RETIRED_KEYS);
        require(stars(oneLeft) == curriculum.totalTaskCount() - 1,
                "1問残っているのに、教材に無い問題のぶんで★が埋まっています: " + stars(oneLeft));

        // 2号店が開くのは★4から。3問と、教材に無い問題では開かない
        require(storeLimit(progressWith(curriculum, starKeys.subList(0, 3), RETIRED_KEYS)) == 1,
                "教材に無い問題のぶんで、カフェの解放条件が早く満たされています");
        require(storeLimit(progressWith(curriculum, starKeys.subList(0, 4), List.of())) > 1,
                "4問終えても2号店が開きません（検査の前提が崩れています）");
    }

    /** 制覇した章へ問題が増えても、報酬の倍率のもとになる数が減らないこと。未制覇の章は数えないこと。 */
    private static void addedTasksKeepReward(Curriculum curriculum) {
        Chapter chapter = curriculum.chapters().get(0);
        Set<String> all = new HashSet<>();
        chapter.lessons().forEach(lesson -> all.addAll(lesson.taskKeys()));
        int total = curriculum.taskCount(chapter);
        require(curriculum.masteredTaskCount(all, Set.of()) == total, "制覇した章の問題が数えられていません");

        // 1問残った状態は「問題が1問増えた」のと同じ
        Set<String> oneLeft = new HashSet<>(all);
        oneLeft.remove(all.iterator().next());
        require(curriculum.masteredTaskCount(oneLeft, Set.of(chapter.id())) == total - 1,
                "一度制覇した章に問題が増えると、報酬の倍率から章ごと外れます");
        require(curriculum.masteredTaskCount(oneLeft, Set.of()) == 0,
                "まだ制覇していない章の問題が、報酬の倍率に数えられています");
    }

    /** 問題に {@code required} を書いた教材は、true でも false でも読み込めないこと。 */
    private static void requiredIsRejected() throws Exception {
        String chapter = Files.readString(Path.of("content", "ch01-hello.json"));
        String kind = "\"kind\": \"drill\",";
        require(chapter.contains(kind), "ch01-hello.json に kind がありません（検査の前提が崩れています）");
        require(loadChapter(chapter) == null, "手を加えていない章が読み込めません: " + loadChapter(chapter));
        for (String value : List.of("false", "true")) {
            String error = loadChapter(chapter.replaceFirst(kind, kind + " \"required\": " + value + ","));
            require(error != null && error.contains("required"),
                    "required: " + value + " を書いた問題が、断られずに読み込まれました: " + error);
        }
    }

    /** 1章だけの教材として読み込む。@return 断られた理由。読み込めたら null */
    private static String loadChapter(String chapterJson) throws Exception {
        Path dir = Files.createTempDirectory("jq-star-content-");
        Path manifest = dir.resolve("manifest.json");
        Path chapter = dir.resolve("ch01-hello.json");
        try {
            Files.writeString(manifest, """
                    {"parts": [{"id": "p", "title": "確認", "chapters": ["ch01-hello.json"]}]}
                    """);
            Files.writeString(chapter, chapterJson);
            new ContentLoader(dir).load();
            return null;
        } catch (IllegalStateException e) {
            return String.valueOf(e.getMessage());
        } finally {
            Files.deleteIfExists(manifest);
            Files.deleteIfExists(chapter);
            Files.deleteIfExists(dir);
        }
    }

    /** 渡した問題を終えた人の、画面へ渡す進捗。 */
    private static Map<String, Object> progressWith(
            Curriculum curriculum, List<String> starKeys, List<String> extraKeys) throws Exception {
        Path dir = Files.createTempDirectory("jq-star-count-");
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
