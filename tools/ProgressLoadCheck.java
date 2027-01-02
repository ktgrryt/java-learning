import jq.progress.ProgressStore;
import jq.json.MiniJson;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/**
 * 進捗ファイルが素直に読めないときの振る舞いを確かめる。
 *
 * <p>ここで守りたいのは<b>「読めなかったからといって記録を捨てない」</b>ことである。
 * 失敗は2通りあり、扱いが違う（{@code ProgressStore.load}）。</p>
 *
 * <ul>
 *   <li><b>JSONとして読めない</b>（切り詰められた・書きかけ）… 救えるものが無いので退避して作り直す。
 *       控えは上書きしない（{@code .broken} → {@code .broken.2} → …）。</li>
 *   <li><b>JSONは読めたが1件だけ形が違う</b> … その1件だけ飛ばし、<b>残りは全て保つ</b>。
 *       ファイルも退避しない。以前はここで丸ごと初期化していた。</li>
 * </ul>
 *
 * <p>3つめの「JSONは読めたのに取り込みで落ちた（＝こちら側の不具合）」は、
 * データからは起こせないのでここでは扱わない。そちらは
 * {@code ProgressStore.LoadFailedException} を投げてファイルに触らない作りにしてある
 * （{@code jq.App.openProgress} が案内を出して起動を諦める）。</p>
 */
public final class ProgressLoadCheck {

    /** ★2つ・下書き1つ・コイン入りの、普通の進捗。 */
    private static final String SOUND = "{\"onboardingCompleted\":true,"
            + "\"cleared\":{\"1-1#1\":{\"clearedAt\":\"2026-08-01\",\"hintsUsed\":0,\"attempts\":2},"
            + "\"2-3#1\":{\"clearedAt\":\"2026-08-02\",\"hintsUsed\":1,\"attempts\":1}},"
            + "\"codes\":{\"3-1#1\":\"// 大事な下書き\"},"
            + "\"clearDates\":[\"2026-08-01\",\"2026-08-02\"],"
            + "\"cafe\":{\"cash\":54321,\"lifetimeCash\":99999,\"economyVersion\":2}}";

    private static final ProgressStore.CafeLearningProgress ZERO =
            new ProgressStore.CafeLearningProgress(0, 0);

    private static void ok(String label, boolean condition) {
        if (!condition) {
            throw new IllegalStateException("NG " + label);
        }
        System.out.println("OK  " + label);
    }

    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("jq-progress-load-");
        try {
            unreadableIsRetired(dir);
            backupsAreNotOverwritten(dir);
            oneBadEntryDoesNotWipeTheRest(dir);
            emptyFileIsLeftAlone(dir);
            resetKeepsABackup(dir);
            writesLandOnDiskBeforeTheSwap(dir);
            failedWritesAreReported(dir);
            reorderedTasksKeepTheirOwnProgress(dir);
            shuffledChoicesKeepPointingAtTheSameAnswer(dir);
            rewrittenQuizzesForgetTheOldAnswer(dir);
            exportAndImportRoundTripAndBackup(dir);
            invalidImportLeavesStateUntouched(dir);
            largeIntegersAndNegativeSeedSurviveRoundTrip(dir);
            System.out.println();
            System.out.println("PROGRESS LOAD OK: 読めないファイルの退避（控えを上書きしない）・"
                    + "形の違う1件で全体を捨てないこと・リセット前の控え・"
                    + "差し替える前に中身をディスクへ載せること・"
                    + "並べ替えた課題の進捗を同じ課題へ移すこと・"
                    + "選択肢を並べ替えたクイズの回答の読み替え（1度だけ）・"
                    + "問いを差し替えたクイズの記録の破棄（1度だけ）・"
                    + "エクスポートとインポート（控えの保全・不正データの拒否）・"
                    + "64bit整数と負のシードの往復保全を確認しました");
        } finally {
            deleteTree(dir);
        }
    }

    /** 書けなかったことを覚えて画面へ伝え、書けるようになったら取り消す。 */
    private static void failedWritesAreReported(Path dir) throws Exception {
        Path file = dir.resolve("unwritable.json");
        ProgressStore store = new ProgressStore(file);
        Path blocker = Files.createDirectory(dir.resolve("unwritable.json.tmp"));   // 一時ファイルを作れなくする
        store.saveCode("1-1#1", "// 書けない間の下書き");
        store.flushNow();
        ok("書けなかったら saveFailed になる", store.saveFailed() && !Files.exists(file));

        Files.delete(blocker);
        store.flushNow();
        ok("書けるようになったら下書きが残り、saveFailed も戻る",
                !store.saveFailed() && read(file).contains("書けない間の下書き"));
    }

    /** JSONとして読めないファイルは、退避して作り直す（起動できないままにはしない）。 */
    private static void unreadableIsRetired(Path dir) throws Exception {
        Path file = dir.resolve("truncated.json");
        // 電源断で書きかけが残った形（閉じ括弧が無い）
        write(file, "{\"onboardingCompleted\":true,\"cleared\":{\"1-1#1\":");
        ProgressStore store = new ProgressStore(file);
        ok("読めないファイルは退避される", !Files.exists(file));
        ok("控えが残る", Files.exists(dir.resolve("truncated.json.broken")));
        ok("進捗は初期化されて起動できる", store.clearedIds().isEmpty());

        store.saveCode("37-2#1", "// 復旧後に書いた新しい実機演習");
        store.flushNow();
        ProgressStore again = new ProgressStore(file);
        ok("復旧後に書いた現行キーを次の起動で読み替えない",
                "// 復旧後に書いた新しい実機演習".equals(again.savedCode("37-2#1")));
    }

    /** 2回目の失敗で、1回目に取っておいた控えを潰さない。 */
    private static void backupsAreNotOverwritten(Path dir) throws Exception {
        Path file = dir.resolve("again.json");
        Path first = dir.resolve("again.json.broken");
        Path second = dir.resolve("again.json.broken.2");

        write(file, SOUND.substring(0, SOUND.length() - 3));    // 本物だが切り詰められている
        new ProgressStore(file);
        ok("1回目は .broken へ", Files.exists(first));

        write(file, "{\"壊れている\":");
        new ProgressStore(file);
        ok("2回目は .broken.2 へ", Files.exists(second));
        ok("1回目の控え（本物の記録）が残っている",
                read(first).contains("大事な下書き"));
        ok("2回目の控えは2回目の中身", read(second).contains("壊れている"));
    }

    /**
     * 1件だけ形が違うファイルで、他の記録を捨てない。
     *
     * <p>{@code cleared} の1件が数値になっている（＝手で編集した・古い版が書いた）状態。
     * 以前はここで例外になり、★もコードもコインも全て初期化されて
     * ファイルまで退避されていた。</p>
     */
    private static void oneBadEntryDoesNotWipeTheRest(Path dir) throws Exception {
        Path file = dir.resolve("odd-entry.json");
        write(file, SOUND.replace("\"2-3#1\":{\"clearedAt\":\"2026-08-02\",\"hintsUsed\":1,\"attempts\":1}",
                "\"2-3#1\":5"));
        ProgressStore store = new ProgressStore(file);

        ok("ファイルは退避されない", Files.exists(file));
        ok("控えも作られない", !Files.exists(dir.resolve("odd-entry.json.broken")));
        ok("形の違う1件だけ落ちる", !store.clearedIds().contains("2-3#1"));
        ok("他の★は残る", store.clearedIds().contains("1-1#1"));
        ok("書いたコードも残る", "// 大事な下書き".equals(store.savedCode("3-1#1")));
        ok("コインも残る", cash(store) == 54321);
        ok("初回案内は済みのまま", store.isOnboardingCompleted());

        // reviewPlans / quizPlans も同じ守り方をしている
        Path plans = dir.resolve("odd-plans.json");
        write(plans, SOUND.substring(0, SOUND.length() - 1)
                + ",\"reviewPlans\":{\"1-1#1\":7},\"quizPlans\":{\"1-1#0\":\"x\"}}");
        ProgressStore planStore = new ProgressStore(plans);
        ok("予定の1件が形違いでも捨てない", planStore.clearedIds().contains("1-1#1")
                && Files.exists(plans));
    }

    /** 中身が無いファイルは、退避もせず初期状態で起動する（書き出しで埋まる）。 */
    private static void emptyFileIsLeftAlone(Path dir) throws Exception {
        Path file = dir.resolve("empty.json");
        write(file, "");
        ProgressStore store = new ProgressStore(file);
        ok("空ファイルは退避しない", Files.exists(file)
                && !Files.exists(dir.resolve("empty.json.broken")));
        ok("空ファイルは初期状態", store.clearedIds().isEmpty());
    }

    /**
     * リセットは控えを取ってから消す。2度目のリセットで1度目の控えを潰さない。
     *
     * <p>壊れたときは {@code .broken} が残るのに、利用者が押したときは何も残らなかった。
     * 設定パネルからワンクリック（確認1回）なので、押し間違いが取り返せなかった。</p>
     */
    private static void resetKeepsABackup(Path dir) throws Exception {
        Path file = dir.resolve("reset.json");
        write(file, SOUND);
        ProgressStore store = new ProgressStore(file);
        ok("リセット前に★がある", store.clearedIds().contains("1-1#1"));

        store.resetAll();
        store.flushNow();

        Path first = dir.resolve("reset.json.before-reset");
        ok("リセット前の控えが残る", Files.exists(first));
        ok("控えには消える前の記録が入っている", read(first).contains("大事な下書き"));
        ok("本体は消えている", store.clearedIds().isEmpty());
        ok("本体のコインも消えている", cash(store) == 0);

        // 2度目のリセットで、1度目の控え（本物の記録）を潰さない
        store.resetAll();
        store.flushNow();
        ok("2度目は .before-reset.2 へ", Files.exists(dir.resolve("reset.json.before-reset.2")));
        ok("1度目の控えは元のまま", read(first).contains("大事な下書き"));
    }

    /**
     * 差し替える前に中身をディスクへ載せる（{@code force}）。
     *
     * <p>ここで確かめられるのは「書けて、読み直せて、途中で終わっていない」ことまでである。
     * 電源を落とす検査はできないので、<b>差し替えのあとに残るのが完全なファイルであること</b>を
     * 押さえておく（{@code .tmp} が残らないことも含めて）。</p>
     */
    private static void writesLandOnDiskBeforeTheSwap(Path dir) throws Exception {
        Path file = dir.resolve("durable.json");
        ProgressStore store = new ProgressStore(file);
        store.saveCode("9-9#1", "// ディスクまで届いているか");
        store.flushNow();

        ok("本体が書かれている", Files.exists(file));
        ok("一時ファイルが残らない", !Files.exists(dir.resolve("durable.json.tmp")));
        ok("書いた内容を読み直せる", read(file).contains("ディスクまで届いているか"));
        ok("途中で終わっていない", read(file).strip().endsWith("}"));
        ok("読み直しても同じ", "// ディスクまで届いているか"
                .equals(new ProgressStore(file).savedCode("9-9#1")));
    }

    /**
     * 必須の実機演習を先頭へ移しても、旧1問目の記録が新しい実機演習へ化けない。
     * ★だけでなく下書き・ヒント・提出回数・復習予定・カフェ内の問題キーもまとめて見る。
     */
    private static void reorderedTasksKeepTheirOwnProgress(Path dir) throws Exception {
        Path file = dir.resolve("task-move.json");
        write(file, """
                {
                  "onboardingCompleted": true,
                  "cleared": {
                    "37-2#1": {"clearedAt":"2026-08-01","hintsUsed":1,"attempts":3},
                    "37-2#2": {"clearedAt":"2026-08-02","hintsUsed":0,"attempts":1}
                  },
                  "codes": {"37-2#1":"// parser", "37-2#2":"// deadlock lab"},
                  "hintsRevealed": {"37-2#1":1, "37-2#2":2},
                  "attempts": {"37-2#1":3, "37-2#2":4},
                  "bestPassed": {"37-2#1":5, "37-2#2":6},
                  "reviewWeightScale": 4,
                  "reviewWeight": {"37-2#1":7, "37-2#2":8},
                  "reviewPlans": {
                    "37-2#1":{"level":1,"at":"2026-08-03","failAt":"","clean":0},
                    "37-2#2":{"level":2,"at":"2026-08-04","failAt":"","clean":1}
                  },
                  "bookmarks": ["37-2#1"],
                  "cafe": {
                    "economyVersion":2,
                    "masteryTaskRun":["37-2#1"],
                    "masteryTasks":["37-2#1"],
                    "reviewPaidTasks":["37-2#1"],
                    "masteryDayTasks":["37-2#1"]
                  }
                }
                """);

        ProgressStore store = new ProgressStore(file);
        ok("旧実機演習の下書きは新1問目へ移る",
                "// deadlock lab".equals(store.savedCode("37-2#1")));
        ok("旧Java集計の下書きは新2問目へ移る",
                "// parser".equals(store.savedCode("37-2#2")));
        ok("ヒント記録も課題と一緒に入れ替わる", store.hintsRevealed("37-2#1") == 2);
        ok("ケース記録も課題と一緒に入れ替わる", store.bestPassed("37-2#1") == 6);
        ok("苦手度も課題と一緒に入れ替わる", store.reviewWeight("37-2#1") == 8);
        ok("しおりも元の課題を指す", store.isBookmarked("37-2#2"));

        // 保存を1回起こし、非公開の記録と適用済み印も書き出された形で確認する。
        store.saveCode("9-9#1", "// save migration");
        store.flushNow();
        Map<String, Object> saved = MiniJson.parseObject(read(file));
        ok("提出回数も課題と一緒に入れ替わる",
                MiniJson.intOf(MiniJson.obj(saved, "attempts"), "37-2#1", 0) == 4);
        ok("復習予定も課題と一緒に入れ替わる",
                MiniJson.obj(saved, "reviewPlans").containsKey("37-2#1"));
        Map<String, Object> cafe = MiniJson.obj(saved, "cafe");
        ok("カフェ内の復習記録も課題と一緒に移る",
                MiniJson.list(cafe, "masteryTasks").contains("37-2#2")
                        && MiniJson.list(cafe, "reviewPaidTasks").contains("37-2#2"));
        ok("課題移動の適用済み印が残る",
                MiniJson.list(saved, "appliedTaskMoves").contains("practice-first-2026-09-04"));

        ProgressStore again = new ProgressStore(file);
        ok("2度目は課題を入れ替え直さない",
                "// deadlock lab".equals(again.savedCode("37-2#1"))
                        && "// parser".equals(again.savedCode("37-2#2")));
    }

    /**
     * 選択肢を並べ替えたクイズで、記録した回答が<b>同じ選択肢を指したまま</b>になる。
     *
     * <p>`quizChoices` が持つのは選んだ<b>番号</b>なので、教材で選択肢を並べ替えると
     * そのままでは別の文を指す（正解が誤答に化ける）。{@code QUIZ_SWAPS} で番号を読み替え、
     * 印を進捗ファイルへ残して<b>二度は読み替えない</b>ことを確かめる。
     * ここで使う `60-2#0` は 0番と1番を入れ替えた回で、正解は1番へ移っている。</p>
     */
    private static void shuffledChoicesKeepPointingAtTheSameAnswer(Path dir) throws Exception {
        Path file = dir.resolve("quiz-swap.json");
        // 並べ替える前に「0番（当時の正解）」を選んで正解していた記録
        write(file, "{\"onboardingCompleted\":true,\"quizChoices\":{\"60-2#0\":0,\"60-1#0\":0}}");

        ProgressStore store = new ProgressStore(file);
        ok("並べ替えた回の回答は新しい位置へ動く", store.quizChoice("60-2", 0) == 1);
        ok("並べ替えていない回はそのまま", store.quizChoice("60-1", 0) == 0);

        store.flushNow();
        ok("適用済みの印が残る", read(file).contains("quiz-positions-2026-08-26"));

        ProgressStore again = new ProgressStore(file);
        ok("2度目は読み替えない（元へ戻らない）", again.quizChoice("60-2", 0) == 1);

        // 先頭以外の入れ替えも同じように動く（`8-9#0` は4番目と3番目の入れ替え）。
        // キーの読み替え（QUIZ_MOVES）は済んだ印を入れて、番号の読み替えだけを見る
        Path other = dir.resolve("quiz-swap-mid.json");
        write(other, "{\"onboardingCompleted\":true,"
                + "\"appliedQuizMoves\":[\"ch07-varargs-2026-08-26\",\"quiz-placement-2026-08-26\",\"lesson-split-2026-12-28\"],"
                + "\"quizChoices\":{\"8-9#0\":3,\"8-5#0\":1}}");
        ProgressStore mid = new ProgressStore(other);
        ok("入れ替えた側は相手の位置へ", mid.quizChoice("8-9", 0) == 2);
        ok("入れ替えに関わらない番号はそのまま", mid.quizChoice("8-5", 0) == 1);

        // 印が1つも無い古いファイルでは、キーの読み替え → 番号の読み替えの順で通る
        // （旧 `8-5#3` → `8-5#0` → いまの `8-9#0` で、そこは4番目と3番目の入れ替え）
        Path both = dir.resolve("quiz-swap-legacy.json");
        write(both, "{\"onboardingCompleted\":true,\"quizChoices\":{\"8-5#3\":3}}");
        ProgressStore legacy = new ProgressStore(both);
        ok("キーと番号の両方が読み替わる", legacy.quizChoice("8-9", 0) == 2);

        // 記録が無いファイルにも印だけ立てる（この実行で書いた番号を次に読み替えないため）
        Path fresh = dir.resolve("quiz-swap-fresh.json");
        ProgressStore blank = new ProgressStore(fresh);
        blank.saveCode("60-2#1", "// 何か書いた");
        blank.flushNow();
        ok("新しいファイルにも印が入る", read(fresh).contains("quiz-positions-2026-08-26"));
    }

    /**
     * 問いそのものを差し替えたクイズは、<b>前の問いへの回答を持ち越さない</b>。
     *
     * <p>残すと、学習者が見たことのない問いに正解や誤答の印が付く。{@code QUIZ_RESETS} の
     * キーだけ、選んだ番号・復習の予定・しおりを消し、ほかのクイズと★はそのまま残す。
     * 印を残し、<b>差し替えたあとに答え直した記録は二度と消さない</b>ことも確かめる。
     * ここで使う `50-4#5` は、2026-09-28に問いを差し替えた回。</p>
     */
    private static void rewrittenQuizzesForgetTheOldAnswer(Path dir) throws Exception {
        Path file = dir.resolve("quiz-reset.json");
        write(file, "{\"onboardingCompleted\":true,"
                + "\"cleared\":{\"50-4#q\":{\"clearedAt\":\"2026-08-01\",\"hintsUsed\":0,\"attempts\":1}},"
                + "\"quizChoices\":{\"50-4#5\":1,\"50-4#4\":2},"
                + "\"quizPlans\":{\"50-4#5\":{\"level\":3,\"at\":\"2026-08-01\"},"
                + "\"50-4#4\":{\"level\":2,\"at\":\"2026-08-01\"}},"
                + "\"quizBookmarks\":[\"50-4#5\",\"50-4#4\"],"
                + "\"cafe\":{\"economyVersion\":2,\"rewardedQuizzes\":[\"50-4#5\",\"50-4#4\"]}}");

        ProgressStore store = new ProgressStore(file);
        ok("差し替えた問いの回答は消える", store.quizChoice("50-4", 5) == null);
        ok("差し替えた問いのしおりも消える", !store.isQuizBookmarked("50-4", 5));
        ok("ほかのクイズの回答は残る", store.quizChoice("50-4", 4) == 2);
        ok("ほかのクイズのしおりは残る", store.isQuizBookmarked("50-4", 4));
        ok("★は動かない", store.clearedIds().contains("50-4#q"));
        ProgressStore tips = new ProgressStore(file);
        ProgressStore.CafeLearningProgress none = new ProgressStore.CafeLearningProgress(0, 0);
        ok("差し替えた問いに初めて正解したら、チップが出る",
                tips.recordQuiz("50-4", 5, 0, true, none).cash() > 0);
        ok("答えたことのあるクイズでは、チップは出ない",
                tips.recordQuiz("50-4", 4, 0, true, none).cash() == 0);

        store.flushNow();
        Map<String, Object> saved = MiniJson.parseObject(read(file));
        ok("差し替えた問いの復習の予定も消える",
                !MiniJson.obj(saved, "quizPlans").containsKey("50-4#5")
                        && MiniJson.obj(saved, "quizPlans").containsKey("50-4#4"));
        ok("適用済みの印が残る",
                MiniJson.list(saved, "appliedQuizResets").contains("quiz-rewrite-2026-09-28"));

        // 差し替えたあとに答え直した記録は、印があるので次の起動で消さない
        String answered = read(file).replace("\"quizChoices\":{", "\"quizChoices\":{\"50-4#5\":1,");
        write(file, answered);
        ProgressStore again = new ProgressStore(file);
        ok("答え直した記録は2度目に消さない", Integer.valueOf(1).equals(again.quizChoice("50-4", 5)));

        // 記録が無いファイルにも印だけ立てる（この実行で答えた新しい問いを次に消さないため）
        Path fresh = dir.resolve("quiz-reset-fresh.json");
        ProgressStore blank = new ProgressStore(fresh);
        blank.saveCode("50-1#1", "// 何か書いた");
        blank.flushNow();
        ok("新しいファイルにも印が入る", read(fresh).contains("quiz-rewrite-2026-09-28"));

        // 同じ回に移した `29-5#0` → `29-4#4` は、記録を捨てずにキーだけ読み替える。
        // それより前の段（2026-08-26）は済んだ印を入れて、この段だけを見る
        Path moved = dir.resolve("quiz-move-forward.json");
        write(moved, "{\"onboardingCompleted\":true,"
                + "\"appliedQuizMoves\":[\"ch07-varargs-2026-08-26\",\"quiz-placement-2026-08-26\"],"
                + "\"quizChoices\":{\"29-5#0\":1,\"29-5#1\":0}}");
        ProgressStore forward = new ProgressStore(moved);
        ok("教えたレッスンへ移したクイズは、回答を持って移る", Integer.valueOf(1).equals(forward.quizChoice("29-4", 4)));
        ok("残ったクイズは詰めた番号で読める", Integer.valueOf(0).equals(forward.quizChoice("29-5", 0)));
        ok("移したあとの古い番号には何も残らない", forward.quizChoice("29-5", 1) == null);
    }

    /** エクスポートとインポートで記録を移せ、直前の状態は .before-import に残る。 */
    private static void exportAndImportRoundTripAndBackup(Path dir) throws Exception {
        Path srcFile = dir.resolve("export-src.json");
        write(srcFile, SOUND);
        ProgressStore src = new ProgressStore(srcFile);
        // まだディスクへ載る前の下書きも、そのままエクスポートに含まれる
        src.saveCode("4-1#1", "// 未フラッシュの下書き");
        String exported = src.exportJson();
        ok("エクスポートに未フラッシュの下書きも含まれる", exported.contains("未フラッシュの下書き"));

        Path dstFile = dir.resolve("import-dst.json");
        ProgressStore dst = new ProgressStore(dstFile);
        dst.markCleared("1-1#1");
        dst.saveCode("1-1#1", "// 元の端末のコード");
        dst.flushNow();

        String backup1 = dst.importJson(exported);
        ok("1回目のインポートで控えを取れる", "import-dst.json.before-import".equals(backup1));
        ok("控えにインポート前の記録が残る",
                read(dir.resolve(backup1)).contains("元の端末のコード"));
        ok("インポートした★と下書きが反映される",
                dst.clearedIds().contains("2-3#1")
                        && "// 未フラッシュの下書き".equals(dst.savedCode("4-1#1")));
        ok("インポート直後にディスクへ書き出される",
                read(dstFile).contains("未フラッシュの下書き"));

        // 2回目のインポート（古い版の進捗）では、1回目の控えを潰さず .2 へ逃がし、読み替えも効く
        String backup2 = dst.importJson("{\"onboardingCompleted\":true,"
                + "\"quizChoices\":{\"50-4#5\":1,\"50-4#4\":2}}");
        ok("2回目のインポートの控えは .before-import.2 になる",
                "import-dst.json.before-import.2".equals(backup2));
        ok("1回目の控えは上書きされない",
                read(dir.resolve(backup1)).contains("元の端末のコード"));
        ok("古い版の進捗をインポートしても読み替え・破棄が効く",
                dst.quizChoice("50-4", 5) == null
                        && Integer.valueOf(2).equals(dst.quizChoice("50-4", 4)));

        // 再起動してもインポート後の内容がそのまま読める
        ProgressStore reopened = new ProgressStore(dstFile);
        ok("再読み込みしてもインポート後の状態が保たれる",
                Integer.valueOf(2).equals(reopened.quizChoice("50-4", 4)));
    }

    /** 不正なJSONや無関係なファイルをインポートしようとしても、元の進捗を壊さない。 */
    private static void invalidImportLeavesStateUntouched(Path dir) throws Exception {
        Path file = dir.resolve("import-invalid.json");
        write(file, SOUND);
        ProgressStore store = new ProgressStore(file);
        String beforeDisk = read(file);

        String[] badInputs = {
            "",
            "   ",
            "{壊れたJSON",
            "[1, 2, 3]",
            "{\"name\":\"unrelated-package\"}",
            "{\"cleared\":[]}",
            "{\"onboardingCompleted\":\"yes\"}"
        };
        for (String bad : badInputs) {
            boolean rejected = false;
            try {
                store.importJson(bad);
            } catch (IllegalArgumentException e) {
                rejected = true;
            }
            ok("不正なインポートを断る: " + bad, rejected);
        }
        ok("断ったあともメモリ上の★はそのまま",
                store.clearedIds().contains("1-1#1") && store.clearedIds().contains("2-3#1"));
        ok("断ったあともディスクのファイルは変わらない", beforeDisk.equals(read(file)));
        ok("失敗時に不要な控えファイルを作らない",
                !Files.exists(dir.resolve("import-invalid.json.before-import")));
    }

    /**
     * 大きなコインの額や負の64bit乱数シードが、保存→再読込で変わったり0に潰れたりしない。
     * コインは上限を無くすため double で持つ（→ {@code CafeEconomy.cafeCash}）。
     */
    private static void largeIntegersAndNegativeSeedSurviveRoundTrip(Path dir) throws Exception {
        long exactCash = 9_007_199_254_740_991L;          // 2^53 - 1。コインはここまで1つも狂わない
        long hugeLifetime = 110_000_000_000_000_123L;     // 11京超。コインは double なので15桁が正しければよい
        long negativeSeed = -4_234_567_890_123_456_789L;  // 負の64bit乱数シード

        Path file = dir.resolve("large-long.json");
        write(file, "{\"onboardingCompleted\":true,\"cafe\":{"
                + "\"economyVersion\":42,"
                + "\"cash\":" + exactCash + ","
                + "\"lifetimeCash\":" + hugeLifetime + ","
                + "\"luckyCoinUnlockSeed\":" + negativeSeed
                + "}}");

        ProgressStore store = new ProgressStore(file);
        ok("9,007兆までのコイン残高が1コインも狂わずに読める", cash(store) == exactCash);

        // 別の変更で再保存させ、ディスクへ書き戻した値も一致することを確かめる
        store.saveCode("1-1#1", "// roundtrip");
        store.flushNow();

        Map<String, Object> saved = MiniJson.parseObject(read(file));
        Map<String, Object> cafe = MiniJson.obj(saved, "cafe");
        ok("再保存後も cash が1コインもずれない",
                ((Number) cafe.get("cash")).longValue() == exactCash);
        ok("11京超の lifetimeCash は15桁まで正しい",
                Math.abs(((Number) cafe.get("lifetimeCash")).doubleValue() / hugeLifetime - 1) < 1e-15);
        ok("再保存後も負の64bit luckyCoinUnlockSeed が0に潰れず保持される",
                ((Number) cafe.get("luckyCoinUnlockSeed")).longValue() == negativeSeed);
        ok("Long.MAX_VALUE 超の double を書き出しても Long.MAX_VALUE に飽和しない",
                !MiniJson.write(1e20).equals(String.valueOf(Long.MAX_VALUE)));

        // long の上限（約922京）を超えても、保存と読み込みをくり返して額が変わらない
        Path beyond = dir.resolve("beyond-long.json");
        write(beyond, "{\"cafe\":{\"economyVersion\":47,\"cash\":1.2345678901234567E27,\"lifetimeCash\":3.0E27}}");
        for (int i = 0; i < 3; i++) {
            ProgressStore again = new ProgressStore(beyond);
            again.saveCode("1-1#1", "// " + i);
            again.flushNow();
        }
        Object kept = MiniJson.obj(MiniJson.parseObject(read(beyond)), "cafe").get("cash");
        ok("922京を超えた残高も、保存と読み込みをくり返して変わらない",
                ((Number) kept).doubleValue() == 1.2345678901234567E27);
    }

    private static long cash(ProgressStore store) {
        Object cafe = ((Map<?, ?>) store.toClientJson(ZERO)).get("cafe");
        Object value = ((Map<?, ?>) cafe).get("cash");
        return ((Number) value).longValue();
    }

    private static void write(Path file, String text) throws Exception {
        Files.writeString(file, text, StandardCharsets.UTF_8);
    }

    private static String read(Path file) throws Exception {
        return Files.readString(file, StandardCharsets.UTF_8);
    }

    private static void deleteTree(Path dir) throws Exception {
        try (var paths = Files.walk(dir)) {
            paths.sorted(java.util.Comparator.reverseOrder()).forEach(p -> {
                try {
                    Files.deleteIfExists(p);
                } catch (Exception ignored) {
                    // 一時ディレクトリなので消し残っても構わない
                }
            });
        }
    }
}
