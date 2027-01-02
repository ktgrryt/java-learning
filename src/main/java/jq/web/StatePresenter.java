package jq.web;

import jq.content.Chapter;
import jq.content.Curriculum;
import jq.content.CurriculumPart;
import jq.content.Lesson;
import jq.content.Quiz;
import jq.content.Task;
import jq.json.MiniJson;
import jq.progress.ProgressStore;
import jq.runner.ProjectRunner;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

/**
 * カリキュラムと進捗から、画面へ渡す全体状態（{@code /api/state}）と差分（{@code delta}）を組み立てる。
 *
 * <p>{@link CafeApi} と同じく、{@link ApiHandler} から「画面向けの表現」を切り出した協力者。</p>
 */
final class StatePresenter {

    private final ProgressStore progress;
    private final Supplier<Curriculum> curriculum;

    StatePresenter(ProgressStore progress, Supplier<Curriculum> curriculum) {
        this.progress = progress;
        this.curriculum = curriculum;
    }

    /** カリキュラム全体と進捗をまとめて返す。画面はこれ1本で描ける。 */
    Map<String, Object> state() {
        Curriculum c = curriculum.get();
        Set<String> cleared = progress.clearedIds();
        progress.ensureCafeCompletionCatchUp(
                currentCurriculumClearedTaskCount(c, cleared), c.totalTaskCount());

        List<Object> chapters = new ArrayList<>();
        for (Chapter ch : c.chapters()) {
            Map<String, Object> chJson = ch.toPublicJson();
            chJson.put("cleared", chapterComplete(c, ch, cleared));
            chJson.put("clearedCount", c.clearedCount(ch, cleared));
            chJson.put("taskCount", c.taskCount(ch));
            chJson.put("layers", chapterLayers(c, ch, cleared));
            chJson.put("rubric", chapterRubric(c, ch, cleared));

            @SuppressWarnings("unchecked")
            List<Object> lessons = (List<Object>) chJson.get("lessons");
            for (Object lo : lessons) {
                @SuppressWarnings("unchecked")
                Map<String, Object> lJson = (Map<String, Object>) lo;
                String id = (String) lJson.get("id");
                Lesson lesson = c.lesson(id).orElseThrow();
                lJson.put("cleared", lessonComplete(c, lesson, cleared));
                lJson.put("clearedCount", c.clearedCount(lesson, cleared));
                lJson.put("quizResults", quizResults(lesson));
                lJson.put("quizBookmarks", quizBookmarks(lesson));
                lJson.put("rubric", lessonRubric(c, lesson, cleared));

                @SuppressWarnings("unchecked")
                List<Object> tasks = (List<Object>) lJson.get("tasks");
                for (int i = 0; i < tasks.size(); i++) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> tJson = (Map<String, Object>) tasks.get(i);
                    Task task = lesson.tasks().get(i);
                    String key = Lesson.taskKey(id, task.id());
                    tJson.put("cleared", cleared.contains(key));
                    if (task.isMultiFile()) {
                        tJson.put("savedFiles", savedProjectFiles(task, progress.savedCode(key)));
                    } else {
                        tJson.put("savedCode", progress.savedCode(key));
                    }
                    tJson.put("hintsRevealed", progress.hintsRevealed(key));
                    tJson.put("revealedHints", revealedHints(id, task));
                    tJson.put("passedCount", progress.bestPassed(key));
                    tJson.put("solutionUnlocked", solutionUnlocked(id, task, cleared));
                    tJson.put("bookmarked", progress.isBookmarked(key));
                    putReviewState(tJson, key, cleared.contains(key));
                }
            }
            chapters.add(chJson);
        }

        int quizTotal = 0;
        int quizCorrect = 0;
        for (Chapter ch : c.chapters()) {
            for (Lesson lesson : ch.lessons()) {
                quizTotal += lesson.quizzes().size();
                quizCorrect += correctQuizCount(lesson);
            }
        }

        Map<String, Object> m = new LinkedHashMap<>();
        List<Object> parts = new ArrayList<>();
        for (CurriculumPart part : c.parts()) {
            parts.add(part.toPublicJson());
        }
        m.put("parts", parts);
        m.put("chapters", chapters);
        m.put("progress", progress.toClientJson(CafeApi.learningProgress(progress, c, cleared)));
        m.put("totalLessons", c.totalLessonCount());
        m.put("totalTasks", c.totalTaskCount());
        m.put("quizTotal", quizTotal);
        m.put("quizCorrect", quizCorrect);
        return m;
    }

    /**
     * 提出・クイズ回答のあとに返す差分。
     *
     * 全カリキュラムを返すと毎回3MB以上を送り直すことになる（解説やサンプルは
     * 何も変わっていないのに）。画面が描き直しに必要なのは進捗まわりだけなので、
     * それだけを返して、ブラウザ側は手元の state に上書きする
     * （{@code web/app.js} の {@code applyDelta}）。
     *
     * <p>返すのは<b>提出した問題のレッスンと、その章だけ</b>にする。1回の提出で変わり得るのは
     * その問題・そのレッスン・その章・進捗の集計に閉じていて、他の章の★・苦手度・期限は動かない。
     * 全章ぶんを並べていた頃は、1問の提出やクイズ1問の回答ごとに問題666件とレッスン355件
     * （実測で約160KB）を送っていた。</p>
     *
     * <p>章には{@code layers}（3層の到達状況）も載せる。絞ったので1章ぶんの計算で済み、
     * 「章末の問題を通したのに層の表示が変わらない」（再読み込みするまで古いままだった）
     * が直る。{@code rubric} は設定の「学習の記録」が全章ぶんを足して出すので、同じ理由で載せる。</p>
     *
     * @param lessonId 影響を受けたレッスン。呼び出し前に実在を確かめてあること
     */
    Object delta(String lessonId) {
        Curriculum c = curriculum.get();
        Set<String> cleared = progress.clearedIds();
        progress.ensureCafeCompletionCatchUp(
                currentCurriculumClearedTaskCount(c, cleared), c.totalTaskCount());

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("progress", progress.toClientJson(CafeApi.learningProgress(progress, c, cleared)));
        m.put("quizCorrect", totalCorrectQuizCount(c));

        Lesson lesson = c.lesson(lessonId).orElse(null);
        Chapter chapter = lesson == null ? null : c.chapterOf(lessonId);
        if (chapter == null) {
            // 採点中に教材が書き換わってレッスンが消えた場合。★や報酬はもう記録済みなので、
            // 引けるところまで（進捗の集計だけ）返す。ここで失敗にすると、通った提出が
            // エラーとして見えてしまう
            return m;
        }

        Map<String, Object> cm = new LinkedHashMap<>();
        cm.put("id", chapter.id());
        cm.put("cleared", chapterComplete(c, chapter, cleared));
        cm.put("clearedCount", c.clearedCount(chapter, cleared));
        cm.put("layers", chapterLayers(c, chapter, cleared));
        cm.put("rubric", chapterRubric(c, chapter, cleared));

        Map<String, Object> lm = new LinkedHashMap<>();
        lm.put("id", lesson.id());
        lm.put("cleared", lessonComplete(c, lesson, cleared));
        lm.put("clearedCount", c.clearedCount(lesson, cleared));

        // 同じレッスンの他の問題も入れる。ヒントや★は問題ごとだが、まとめて送っても数件で済む
        List<Object> tasks = new ArrayList<>();
        for (Task task : lesson.tasks()) {
            String key = Lesson.taskKey(lesson.id(), task.id());
            Map<String, Object> tm = new LinkedHashMap<>();
            tm.put("lessonId", lesson.id());
            tm.put("taskId", task.id());
            tm.put("cleared", cleared.contains(key));
            tm.put("passedCount", progress.bestPassed(key));
            tm.put("hintsRevealed", progress.hintsRevealed(key));
            tm.put("solutionUnlocked", solutionUnlocked(lesson.id(), task, cleared));
            tm.put("bookmarked", progress.isBookmarked(key));
            putReviewState(tm, key, cleared.contains(key));
            tasks.add(tm);
        }

        m.put("chapters", List.of(cm));
        m.put("lessons", List.of(lm));
        m.put("tasks", tasks);
        m.put("lessonId", lessonId);
        m.put("quizResults", quizResults(lesson));
        m.put("quizBookmarks", quizBookmarks(lesson));
        return m;
    }

    /** 正解した確認クイズの総数。画面のヘッダに出す合計なので、全レッスンから数える。 */
    private int totalCorrectQuizCount(Curriculum c) {
        int correct = 0;
        for (Chapter ch : c.chapters()) {
            for (Lesson lesson : ch.lessons()) {
                correct += correctQuizCount(lesson);
            }
        }
        return correct;
    }

    /**
     * すでに開示済みのヒント本文。まだ開けていないものは含めない。
     *
     * 開示済みのものは隠す意味がないので最初から state に載せる。こうしないと
     * レッスンを開き直すたびに、件数ぶんの POST /api/hint を直列に投げることになる。
     */
    private List<Object> revealedHints(String lessonId, Task task) {
        int revealed = Math.min(
                progress.hintsRevealed(Lesson.taskKey(lessonId, task.id())),
                task.hints().size());
        List<Object> texts = new ArrayList<>(revealed);
        for (int i = 0; i < revealed; i++) {
            texts.add(task.hints().get(i));
        }
        return texts;
    }

    /**
     * 章の3層（概念／コード／実践）の進み具合と、最初に達成した日を返す。
     *
     * <p>達成した層はその場で記録する。導出だけにすると、章へ問題が増えた瞬間に
     * 過去の達成が未達成へ戻ってしまう（{@code ProgressStore#recordLayerCompletion}）。
     */
    private Map<String, Object> chapterLayers(Curriculum c, Chapter chapter, Set<String> cleared) {
        Map<String, Object> layers = new LinkedHashMap<>();
        for (Curriculum.Layer layer : Curriculum.Layer.values()) {
            Curriculum.LayerProgress p = c.layerProgress(chapter, layer, cleared,
                    (lessonId, index) -> {
                        Integer choice = progress.quizChoice(lessonId, index);
                        return choice != null && c.lesson(lessonId)
                                .map(l -> choice == l.quizzes().get(index).answer())
                                .orElse(false);
                    });
            if (p.complete()) {
                progress.recordLayerCompletion(chapter.id(), layer.id());
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("total", p.total());
            m.put("done", p.done());
            m.put("complete", p.complete());
            m.put("completedAt", progress.layerCompletedAt(chapter.id(), layer.id()));
            layers.put(layer.id(), m);
        }
        return layers;
    }

    /**
     * 章の実務rubric（§8.4）。軸ごとに0〜2点と、実務修了の条件を満たすかを返す。
     *
     * <p>測っていない軸は{@code measured=false}にして、0点と区別する。
     * その章に手段が無いことと、測ったが達成していないことは別である。
     */
    private Map<String, Object> chapterRubric(Curriculum c, Chapter chapter, Set<String> cleared) {
        java.util.function.BiPredicate<String, Integer> correct = (lessonId, index) -> {
            Integer choice = progress.quizChoice(lessonId, index);
            return choice != null && c.lesson(lessonId)
                    .map(l -> choice == l.quizzes().get(index).answer())
                    .orElse(false);
        };
        Map<String, Object> dimensions = new LinkedHashMap<>();
        int earned = 0;
        int available = 0;
        for (String dimension : Task.RUBRIC_DIMENSIONS) {
            Curriculum.RubricScore score = c.rubricScore(chapter, dimension, cleared, correct);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("total", score.total());
            m.put("done", score.done());
            m.put("points", score.measured() ? score.points() : null);
            m.put("measured", score.measured());
            dimensions.put(dimension, m);
            if (score.measured()) {
                available += 2;
                earned += score.points();
            }
        }
        Map<String, Object> rubric = new LinkedHashMap<>();
        rubric.put("dimensions", dimensions);
        rubric.put("earned", earned);
        rubric.put("available", available);
        rubric.put("meetsThreshold", c.meetsRubricThreshold(chapter, cleared, correct));
        return rubric;
    }

    /**
     * レッスンのrubric。軸ごとの対象数と達成数だけを返す（点数は章でまとめて出す）。
     *
     * <p>「この章のどこで診断を学ぶのか」を、レッスン一覧の並びで読めるようにするため。
     * 対象が無い軸は入れない。空の軸を並べても情報にならない。
     */
    private Map<String, Object> lessonRubric(Curriculum c, Lesson lesson, Set<String> cleared) {
        java.util.function.BiPredicate<String, Integer> correct = (lessonId, index) -> {
            Integer choice = progress.quizChoice(lessonId, index);
            return choice != null && c.lesson(lessonId)
                    .map(l -> choice == l.quizzes().get(index).answer())
                    .orElse(false);
        };
        Map<String, Object> dimensions = new LinkedHashMap<>();
        for (String dimension : Task.RUBRIC_DIMENSIONS) {
            Curriculum.RubricScore score =
                    c.lessonRubricScore(lesson, dimension, cleared, correct);
            if (!score.measured()) {
                continue;
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("total", score.total());
            m.put("done", score.done());
            dimensions.put(dimension, m);
        }
        return dimensions;
    }

    /**
     * クイズのしおりの有無。{@code quizResults} と同じ添字で読めるよう、クイズ数と同じ長さで返す。
     */
    private List<Object> quizBookmarks(Lesson lesson) {
        List<Object> flags = new ArrayList<>();
        for (int i = 0; i < lesson.quizzes().size(); i++) {
            flags.add(progress.isQuizBookmarked(lesson.id(), i));
        }
        return flags;
    }

    /**
     * レッスンのクイズの回答状況。まだ答えていない問題は null にする。
     *
     * 答えた問題については正解の番号と解説も返す（答え合わせ済みなので隠す意味がない）。
     * 答える前に正解が漏れないよう、null のときは何も入れない。
     *
     * 復習の期限も答えたクイズだけに載せる。画面はこれを見て「そろそろ確認したいクイズ」
     * だけを復習の段へ出す（問題の {@link #putReviewState} と同じ考え）。
     */
    private List<Object> quizResults(Lesson lesson) {
        List<Object> results = new ArrayList<>();
        for (int i = 0; i < lesson.quizzes().size(); i++) {
            Integer choice = progress.quizChoice(lesson.id(), i);
            if (choice == null) {
                results.add(null);
                continue;
            }
            Quiz quiz = lesson.quizzes().get(i);
            boolean correct = choice == quiz.answer();
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("choice", choice);
            r.put("correct", correct);
            r.put("answer", quiz.answer());
            r.put("explanation", quiz.explanation());
            ProgressStore.ReviewDue due = progress.quizReviewDue(lesson.id(), i, correct);
            r.put("reviewLevel", due.level());
            r.put("reviewDue", due.dueDate());
            r.put("reviewDueDays", due.daysUntilDue());
            results.add(r);
        }
        return results;
    }

    /**
     * 画面で「クリア済み」と見せる条件。問題を全部通し、<b>確認クイズも全部答えた</b>か。
     *
     * <p><b>見るのは「答えたか」だけで、正誤は見ない。</b> 正解で縛ると、一度間違えた人には
     * クリアできなくなったように見える（実際は選び直せるが、正解が表示されたあとに押し直すだけ
     * なので条件として機能しない）。2026-08-26に利用者と3往復して決めた形。</p>
     *
     * <p>★の数・カフェの報酬・章クリアのボーナスは {@link Curriculum#isLessonCleared} の
     * ままにしてある（問題だけで数える）。報酬側もクイズで縛ると、クイズを飛ばして章を
     * 終えていた利用者のブランド倍率がその場で下がり、すでに得たものを取り上げることになる。</p>
     *
     * <p><b>通知はクリアした瞬間に出す。</b> クイズが残っている状態で最後の問題を通したときは
     * 章クリアの通知を出さず（コインは払う）、残りのクイズに答え終えた回に出す
     * （{@code doQuiz}）。「通知が出たのに一覧は学習中」という食い違いを作らないため。</p>
     */
    boolean lessonComplete(Curriculum c, Lesson lesson, Set<String> cleared) {
        return c.isLessonCleared(lesson, cleared) && quizzesAnswered(lesson);
    }

    /** そのレッスンの確認クイズを全部答えているか（正誤は見ない。クイズが無ければ true）。 */
    private boolean quizzesAnswered(Lesson lesson) {
        for (int i = 0; i < lesson.quizzes().size(); i++) {
            if (progress.quizChoice(lesson.id(), i) == null) {
                return false;
            }
        }
        return true;
    }

    /** 章の「クリア済み」。問題を全部通し、章のどのレッスンにもクイズの残りが無いこと。 */
    boolean chapterComplete(Curriculum c, Chapter chapter, Set<String> cleared) {
        if (!c.isChapterCleared(chapter, cleared)) {
            return false;
        }
        for (Lesson lesson : chapter.lessons()) {
            if (!quizzesAnswered(lesson)) {
                return false;
            }
        }
        return true;
    }

    int correctQuizCount(Lesson lesson) {
        int n = 0;
        for (int i = 0; i < lesson.quizzes().size(); i++) {
            Integer choice = progress.quizChoice(lesson.id(), i);
            if (choice != null && choice == lesson.quizzes().get(i).answer()) {
                n++;
            }
        }
        return n;
    }


    /**
     * 復習の状態（苦手度と次の期限）を問題のJSONへ入れる。
     *
     * 期限はクリア済みの問題だけに意味があるので、未クリアでは載せない
     * （画面は「クリア済みのうち期限が来たもの」から出題を決める）。
     */
    private void putReviewState(Map<String, Object> target, String key, boolean cleared) {
        target.put("reviewWeight", progress.reviewWeight(key));
        if (!cleared) {
            return;
        }
        ProgressStore.ReviewDue due = progress.reviewDue(key);
        target.put("reviewLevel", due.level());
        target.put("reviewDue", due.dueDate());
        target.put("reviewDueDays", due.daysUntilDue());
        // 一発正解の連続。画面は「間隔を飛ばしている問題」の印に使う（しきい値はサーバ側）
        target.put("reviewCleanRun", due.cleanRun());
        target.put("reviewFastTrack", due.onFastTrack());
    }
    /** 削除済み教材の古い進捗キーを数えず、現在の教材だけのクリア数を返す。 */
    static int currentCurriculumClearedTaskCount(
            Curriculum c, Set<String> cleared) {
        int count = 0;
        for (Chapter chapter : c.chapters()) {
            count += c.clearedCount(chapter, cleared);
        }
        return count;
    }


    /** 模範解答は「クリア済み」か「ヒントを全部見た」場合に開放する（問題ごと）。 */
    boolean solutionUnlocked(String lessonId, Task task, Set<String> cleared) {
        if (!task.hasSolution()) {
            return false;
        }
        String key = Lesson.taskKey(lessonId, task.id());
        if (cleared.contains(key)) {
            return true;
        }
        return progress.hintsRevealed(key) >= task.hints().size();
    }


    /** 保存済みJSONが壊れていても、教材側の初期ファイルへ戻れるよう安全な分だけ読む。 */
    private static Map<String, Object> savedProjectFiles(Task task, String saved) {
        if (saved == null || saved.isBlank()) return Map.of();
        try {
            Map<String, Object> raw = MiniJson.parseObject(saved);
            Map<String, Object> result = new LinkedHashMap<>();
            for (jq.content.ProjectFile file : task.workspace().editableFiles()) {
                Object content = raw.get(file.path());
                if (content instanceof String text && text.length() <= ProjectRunner.FILE_LIMIT_CHARS) {
                    result.put(file.path(), text);
                }
            }
            return result;
        } catch (RuntimeException ignored) {
            return Map.of();
        }
    }

}
