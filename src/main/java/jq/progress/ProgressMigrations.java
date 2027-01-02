package jq.progress;

import jq.json.MiniJson;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 教材の並べ替え・クイズ移動・概念レッスン化に伴う、旧進捗キーの読み替え定義と適用状態。
 *
 * <p>各マイグレーション段はIDを進捗ファイルへ記録し、1度だけ適用する。
 * {@link ProgressStore} の排他保護下で呼ばれる前提で動作する。</p>
 */
final class ProgressMigrations {

    /**
     * 昔の進捗ファイルのキーを問題キーに読み替える。
     *
     * 1レッスン1問だった頃はレッスンIDそのものがキーだった（"5-2"）。
     * いまは問題ごとに "5-2#1" を使うので、"#" を含まない古いキーを1問目として扱う。
     * こうしないと、これまでの★が全部消えたように見えてしまう。
     */
    static String migrateKey(String key) {
        return key.contains("#") ? key : key + "#1";
    }

    /**
     * 概念レッスンへ変えたレッスンの、昔の★のキー。
     *
     * <p>提出課題が「問題文の表を写すだけ」だったレッスンを、解説と確認クイズだけの
     * 概念レッスンへ変えた（2026-08-17）。★のキーは {@code 50-4#1} から {@code 50-4#q} へ
     * 変わるので、読み替えないと**すでにクリアした人の★が消え、章クリアも外れる**。
     *
     * <p>読み替えるのは★（{@code cleared}）だけにする。書いたコードやヒントの開示数、
     * 復習の記録は、もう存在しない問題のものなので持ち込まない（画面はどこからも読まない）。
     *
     * <p>足し忘れは進捗が消えるまで表に出ないので、{@code tools/LayerCompletionCheck} が
     * この一覧を読み、教材側の概念レッスンがここか「最初から概念」の一覧のどちらかに
     * 入っていることを検査する（{@link #conceptMigratedTaskKeys()}）。
     */
    private static final Map<String, Integer> CONCEPT_MIGRATED_REQUIRED_TASK_COUNTS =
            Map.ofEntries(
                    Map.entry("21-5", 2),
                    Map.entry("27-2", 2),
                    Map.entry("37-1", 2),
                    Map.entry("37-5", 3),
                    Map.entry("45-5", 3),
                    Map.entry("48-1", 1),
                    Map.entry("48-2", 1),
                    Map.entry("50-1", 1),
                    Map.entry("50-3", 1),
                    Map.entry("50-4", 1),
                    Map.entry("50-5", 3),
                    Map.entry("51-1", 1),
                    Map.entry("51-2", 1),
                    Map.entry("51-4", 1),
                    Map.entry("51-5", 3),
                    Map.entry("52-1", 1),
                    Map.entry("52-3", 1),
                    Map.entry("52-4", 1),
                    Map.entry("52-6", 3),
                    Map.entry("52-7", 3),
                    Map.entry("53-1", 1),
                    Map.entry("53-3", 1),
                    Map.entry("53-4", 1),
                    Map.entry("53-5", 1),
                    Map.entry("58-5", 1),
                    Map.entry("61-5", 1),
                    Map.entry("62-6", 1));

    /** 読み替える旧キーの一覧。検査が自前の写しを持たないように公開する。 */
    public static Set<String> conceptMigratedTaskKeys() {
        Set<String> keys = new LinkedHashSet<>();
        CONCEPT_MIGRATED_REQUIRED_TASK_COUNTS.forEach((lessonId, count) -> {
            for (int number = 1; number <= count; number++) {
                keys.add(lessonId + "#" + number);
            }
        });
        return Set.copyOf(keys);
    }

    /**
     * 必須の実践課題を先頭へ移したときの、旧問題キー → 新問題キー。
     *
     * <p>問題キーは表示順の連番なので、単に並べ替えると昔の★・下書き・復習予定が
     * 別の問題へ付く。移した課題と一緒にすべての問題別記録を一度だけ読み替える。</p>
     */
    private record TaskMove(String id, Map<String, String> map) { }

    private static final List<TaskMove> TASK_MOVES = List.of(
            new TaskMove("practice-first-2026-09-04", Map.ofEntries(
                    Map.entry("37-2#1", "37-2#2"),
                    Map.entry("37-2#2", "37-2#1"),
                    Map.entry("37-3#1", "37-3#2"),
                    Map.entry("37-3#2", "37-3#1"),
                    Map.entry("45-4#1", "45-4#2"),
                    Map.entry("45-4#2", "45-4#1"),
                    Map.entry("46-5#1", "46-5#4"),
                    Map.entry("46-5#2", "46-5#2"),
                    Map.entry("46-5#3", "46-5#3"),
                    Map.entry("46-5#4", "46-5#1"),
                    Map.entry("48-5#1", "48-5#5"),
                    Map.entry("48-5#2", "48-5#3"),
                    Map.entry("48-5#3", "48-5#4"),
                    Map.entry("48-5#4", "48-5#1"),
                    Map.entry("48-5#5", "48-5#2"),
                    Map.entry("50-2#1", "50-2#legacy-1"),
                    Map.entry("50-2#2", "50-2#1"),
                    Map.entry("51-3#1", "51-3#2"),
                    Map.entry("51-3#2", "51-3#1"),
                    Map.entry("51-3#3", "51-3#3"),
                    Map.entry("51-3#4", "51-3#4"),
                    Map.entry("52-2#1", "52-2#2"),
                    Map.entry("52-2#2", "52-2#1"),
                    Map.entry("52-5#1", "52-5#2"),
                    Map.entry("52-5#2", "52-5#1"),
                    Map.entry("53-6#1", "53-6#4"),
                    Map.entry("53-6#2", "53-6#2"),
                    Map.entry("53-6#3", "53-6#3"),
                    Map.entry("53-6#4", "53-6#1"),
                    Map.entry("54-2#1", "54-2#2"),
                    Map.entry("54-2#2", "54-2#1"),
                    Map.entry("56-1#1", "56-1#2"),
                    Map.entry("56-1#2", "56-1#1"),
                    Map.entry("60-5#1", "60-5#2"),
                    Map.entry("60-5#2", "60-5#1"),
                    Map.entry("61-6#1", "61-6#2"),
                    Map.entry("61-6#2", "61-6#1"),
                    Map.entry("62-5#1", "62-5#2"),
                    Map.entry("62-5#2", "62-5#1"),
                    Map.entry("62-5#3", "62-5#3"))),
            // 基礎編の重いレッスン（8-1/8-2/8-5/9-3/10-4/13-3/16-5/17-3）を1回1テーマへ分割
            new TaskMove("lesson-split-2026-12-28", Map.ofEntries(
                    Map.entry("8-1#2", "8-7#1"),
                    Map.entry("8-2#2", "8-8#1"),
                    Map.entry("8-5#2", "8-9#1"),
                    Map.entry("9-3#1", "9-6#1"),
                    Map.entry("9-3#2", "9-3#1"),
                    Map.entry("9-3#3", "9-6#2"),
                    Map.entry("10-4#2", "10-6#1"),
                    Map.entry("13-3#1", "13-7#1"),
                    Map.entry("13-3#2", "13-3#1"),
                    Map.entry("16-5#2", "16-7#1"),
                    Map.entry("16-5#3", "16-7#2"),
                    Map.entry("17-3#2", "17-6#1"))),
            // 実践基盤〜総合演習編の重い11レッスンを1回1テーマへ分割
            new TaskMove("lesson-split-later-2026-12-28", Map.ofEntries(
                    Map.entry("45-6#2", "45-8#1"),
                    Map.entry("45-6#3", "45-8#2"),
                    Map.entry("46-4#3", "46-9#1"),
                    Map.entry("47-4#3", "47-6#1"),
                    Map.entry("32-1#2", "32-4#1"),
                    Map.entry("26-3#2", "26-5#1"),
                    Map.entry("26-3#3", "26-3#2"),
                    Map.entry("28-3#2", "28-5#1"),
                    Map.entry("60-2#2", "60-8#1"),
                    Map.entry("60-2#3", "60-8#2"),
                    Map.entry("61-3#2", "61-8#1"),
                    Map.entry("61-3#3", "61-8#2"),
                    Map.entry("54-4#2", "54-8#1"),
                    Map.entry("54-4#3", "54-4#2"),
                    Map.entry("71-5#2", "71-7#1"),
                    Map.entry("63-4#2", "63-6#1"))),
            // 基礎編の残る複数テーマレッスン（5-5/6-5/57-5/20-1）を1回1テーマへ分割
            new TaskMove("lesson-split-basics-2026-12-29", Map.ofEntries(
                    Map.entry("5-5#3", "5-8#1"),
                    Map.entry("6-5#2", "6-7#1"),
                    Map.entry("57-5#2", "57-7#1"),
                    Map.entry("20-1#3", "20-6#1"))),
            // SQLの章を3つに分け、実機の演習を「データベースの設計と運用」の章末へ移した
            new TaskMove("sql-split-2027-01-02", Map.of(
                    "46-5#4", "46-17#4")));

    /**
     * 別のレッスンへ移した確認クイズの、旧キー（{@link #quizKey}）→ 新キー。
     *
     * <p>クイズのキーは「レッスンID#番号」なので、教材でクイズを移したり詰め直したりすると
     * <b>記録した回答が別の問いの答えとして読まれる</b>（正解が誤答に化け、復習の期限もずれる）。
     * 移した回はここへ1段足す。</p>
     *
     * <p><b>段ごとに印（id）を持つ。</b> 適用済みの印は進捗ファイルへ書き、2度目は読み替えない ――
     * 表には `7-5#3` → `7-5#0` のような<b>同じレッスン内の詰め直し</b>が入るので、印が無いと
     * 読み替え後に保存したファイルをもう一度読み替えて、移動先で答えた記録がさらに動く。</p>
     *
     * @param id  進捗ファイルへ残す印
     * @param map 旧キー → 新キー
     */
    private record QuizMove(String id, Map<String, String> map) { }

    /**
     * クイズの置き場所を直した履歴。古い順に並べる。
     *
     * <ul>
     *   <li>2026-08-26a … `7-5`（可変長引数）の5問のうち4問が、オーバーロード（`7-3`）と
     *       引数のコピー（`7-4`）の内容だったので移した。</li>
     *   <li>2026-08-26b … 同じ形が基礎編とファイル入出力の16レッスンにあった
     *       （章の最後のレッスンへクイズを寄せる作りだったため）。<b>クイズはその内容を
     *       教えたレッスンへ置く</b>方針にそろえ、40問を移して残りを詰め直した。</li>
     *   <li>2026-09-28 … 章を分けたあとも `29-5` に残っていた、次の章の `29-4` の内容を問う
     *       1問を `29-4` の末尾へ移した。</li>
     *   <li>2027-01-01 … 罠・ログの秘密・計算量を教える場所を変えたのに合わせて、3問を移した。</li>
     * </ul>
     */
    private static final List<QuizMove> QUIZ_MOVES = List.of(
            new QuizMove("ch07-varargs-2026-08-26", Map.of(
                    "7-5#0", "7-3#0",       // オーバーロードとして成立しないのはどれか
                    "7-5#1", "7-3#1",       // f('A') はどちらが呼ばれるか（拡張変換）
                    "7-5#2", "7-4#0",       // 配列の中身の書き換えは呼び出し元にも見える
                    "7-5#4", "7-4#1",       // 別の配列を代入しても呼び出し元は変わらない
                    "7-5#3", "7-5#0")),     // 可変長引数の決まり（移動先で先頭へ来た）
            new QuizMove("quiz-placement-2026-08-26", Map.ofEntries(
                    Map.entry("1-3#0", "1-1#0"),
                    Map.entry("1-3#1", "1-2#0"),
                    Map.entry("1-3#2", "1-3#0"),
                    Map.entry("1-3#3", "1-3#1"),
                    Map.entry("2-5#0", "2-2#0"),
                    Map.entry("2-5#1", "2-3#0"),
                    Map.entry("2-5#2", "2-1#0"),
                    Map.entry("2-5#3", "2-4#0"),
                    Map.entry("2-5#4", "2-5#0"),
                    Map.entry("2-5#5", "2-5#1"),
                    Map.entry("3-5#0", "3-1#0"),
                    Map.entry("3-5#1", "3-5#0"),
                    Map.entry("3-5#2", "3-5#1"),
                    Map.entry("3-5#3", "3-1#1"),
                    Map.entry("4-6#0", "4-4#0"),
                    Map.entry("4-6#1", "4-6#0"),
                    Map.entry("4-6#2", "4-5#0"),
                    Map.entry("4-6#3", "4-6#1"),
                    Map.entry("5-6#0", "5-3#0"),
                    Map.entry("5-6#1", "5-6#0"),
                    Map.entry("5-6#2", "5-1#0"),
                    Map.entry("5-6#3", "5-4#0"),
                    Map.entry("6-5#0", "6-1#0"),
                    Map.entry("6-5#1", "6-1#1"),
                    Map.entry("6-5#2", "6-5#0"),
                    Map.entry("6-5#3", "6-5#1"),
                    Map.entry("8-5#0", "8-2#0"),
                    Map.entry("8-5#1", "8-2#1"),
                    Map.entry("8-5#2", "8-3#0"),
                    Map.entry("8-5#3", "8-5#0"),
                    Map.entry("8-5#4", "8-1#0"),
                    Map.entry("10-4#0", "10-2#0"),
                    Map.entry("10-4#1", "10-4#0"),
                    Map.entry("10-4#2", "10-3#0"),
                    Map.entry("10-4#3", "10-4#1"),
                    Map.entry("12-4#0", "12-1#0"),
                    Map.entry("12-4#1", "12-3#0"),
                    Map.entry("12-4#2", "12-4#0"),
                    Map.entry("12-4#3", "12-4#1"),
                    Map.entry("13-5#0", "13-2#0"),
                    Map.entry("13-5#1", "13-3#0"),
                    Map.entry("13-5#2", "13-4#0"),
                    Map.entry("13-5#3", "13-5#0"),
                    Map.entry("13-5#4", "13-2#1"),
                    Map.entry("15-3#2", "15-2#0"),
                    Map.entry("15-3#3", "15-1#2"),
                    Map.entry("15-3#4", "15-3#2"),
                    Map.entry("16-5#0", "16-3#0"),
                    Map.entry("16-5#1", "16-2#0"),
                    Map.entry("16-5#2", "16-4#2"),
                    Map.entry("16-5#3", "16-5#0"),
                    Map.entry("16-5#4", "16-1#0"),
                    Map.entry("16-5#5", "16-3#1"),
                    Map.entry("17-4#0", "17-1#0"),
                    Map.entry("17-4#1", "17-1#1"),
                    Map.entry("17-4#2", "17-3#0"),
                    Map.entry("17-4#3", "17-4#0"),
                    Map.entry("17-4#4", "17-4#1"),
                    Map.entry("18-5#0", "18-1#0"),
                    Map.entry("18-5#1", "18-2#0"),
                    Map.entry("18-5#2", "18-4#0"),
                    Map.entry("18-5#3", "18-5#0"),
                    Map.entry("19-4#0", "19-1#1"),
                    Map.entry("19-4#1", "19-2#0"),
                    Map.entry("19-4#2", "19-3#1"),
                    Map.entry("19-4#3", "19-4#0"),
                    Map.entry("57-3#1", "57-1#0"),
                    Map.entry("57-3#2", "57-2#0"),
                    Map.entry("57-3#3", "57-3#1"))),
            // 29-5（第29章の章末）の1問目は、次の章の 29-4 で教える判定順（403と404）を
            // 問うていた。教えたレッスンの末尾へ移し、29-5 の残りを詰める
            new QuizMove("quiz-forward-2026-09-28", Map.of(
                    "29-5#0", "29-4#4",
                    "29-5#1", "29-5#0")),
            // 章末演習の確認クイズを、その内容を教えたレッスンの末尾へ移した。章末では
            // 書く練習に集中でき、クイズは習った直後に解ける
            new QuizMove("quiz-placement-2026-12-26", Map.ofEntries(
                    Map.entry("9-4#0", "9-3#0"),
                    Map.entry("9-4#1", "9-3#1"),
                    Map.entry("9-4#2", "9-2#0"),
                    Map.entry("9-4#3", "9-3#2"),
                    Map.entry("11-4#0", "11-1#1"),
                    Map.entry("11-4#1", "11-2#0"),
                    Map.entry("11-4#2", "11-3#0"),
                    Map.entry("11-4#3", "11-3#1"),
                    Map.entry("11-4#4", "11-2#1"),
                    Map.entry("14-5#0", "14-1#0"),
                    Map.entry("14-5#1", "14-2#2"),
                    Map.entry("14-5#3", "14-4#0"),
                    Map.entry("20-4#0", "20-1#0"),
                    Map.entry("20-4#1", "20-1#1"),
                    Map.entry("20-4#2", "20-1#2"),
                    Map.entry("20-4#3", "20-1#3"),
                    Map.entry("42-5#0", "42-1#1"),
                    Map.entry("42-5#1", "42-5#0"),
                    Map.entry("42-5#2", "42-5#1"),
                    Map.entry("42-5#3", "42-5#2"))),
            // 基礎編の重いレッスン（8-2/8-5/10-4/16-5）を1回1テーマへ分割したのに伴うクイズ移動
            new QuizMove("lesson-split-2026-12-28", Map.ofEntries(
                    Map.entry("8-2#0", "8-8#0"),
                    Map.entry("8-2#1", "8-2#0"),
                    Map.entry("8-5#0", "8-9#0"),
                    Map.entry("8-5#1", "8-5#0"),
                    Map.entry("10-4#0", "10-6#0"),
                    Map.entry("10-4#1", "10-4#0"),
                    Map.entry("16-5#0", "16-7#0"),
                    Map.entry("16-5#1", "16-7#1"))),
            // 実践基盤〜総合演習編の重い11レッスンを1回1テーマへ分割したのに伴うクイズ移動
            new QuizMove("lesson-split-later-2026-12-28", Map.ofEntries(
                    Map.entry("45-6#4", "45-8#0"),
                    Map.entry("45-6#5", "45-8#1"),
                    Map.entry("46-4#0", "46-9#0"),
                    Map.entry("46-4#1", "46-4#0"),
                    Map.entry("46-4#2", "46-9#1"),
                    Map.entry("32-1#2", "32-4#0"),
                    Map.entry("32-1#3", "32-4#1"),
                    Map.entry("26-3#3", "26-5#0"),
                    Map.entry("28-3#3", "28-5#0"),
                    Map.entry("60-2#2", "60-8#0"),
                    Map.entry("61-3#2", "61-8#0"),
                    Map.entry("54-4#0", "54-8#0"),
                    Map.entry("54-4#1", "54-4#0"),
                    Map.entry("54-4#2", "54-8#1"),
                    Map.entry("71-5#0", "71-7#0"),
                    Map.entry("71-5#1", "71-5#0"),
                    Map.entry("63-4#1", "63-6#0"))),
            // 基礎編の残る複数テーマレッスン（6-5/57-5/20-1）を1回1テーマへ分割したのに伴うクイズ移動
            new QuizMove("lesson-split-basics-2026-12-29", Map.ofEntries(
                    Map.entry("6-5#1", "6-7#0"),
                    Map.entry("57-5#2", "57-7#0"),
                    Map.entry("57-5#3", "57-7#1"),
                    Map.entry("20-1#2", "20-6#0"),
                    Map.entry("20-1#3", "20-6#1"))),
            // 教える場所を変えたクイズ。nextInt と nextLine の罠は 3-4 へ、ログに出しては
            // いけない値は 29-3 へ、二重ループの伸び方は計算量を教える 67-1 へ移した
            new QuizMove("curriculum-order-2027-01-01", Map.ofEntries(
                    Map.entry("3-2#0", "3-4#1"),
                    Map.entry("38-2#2", "29-3#1"),
                    Map.entry("38-2#3", "38-2#2"),
                    Map.entry("38-2#4", "38-2#3"),
                    Map.entry("52-4#2", "67-1#0"))));

    /**
     * 選択肢を並べ替えたクイズの、<b>入れ替えた相手の位置</b>（クイズキー → `t`）。
     *
     * <p>{@code quizChoices} が持っているのは学習者が選んだ<b>番号</b>なので、教材側で
     * 選択肢を並べ替えると、同じ番号が別の文を指すようになる（正解した記録が誤答に化け、
     * 復習の苦手度もずれる）。並べ替えた回はここへ1段足し、記録した番号を新しい位置へ
     * 読み替える ―― 記録を捨てるより安全で、★・正解数・払ったチップ・復習の期限が
     * どれも動かない。</p>
     *
     * <p>入っているのは<b>2つの位置の入れ替えだけ</b>（正解を置きたい場所へ動かすので、
     * 3つ以上を回す必要がない）。読み替えは「片方なら相手、相手なら片方、ほかはそのまま」で
     * 済む（{@link #migrateQuizChoice}）。</p>
     *
     * @param id  進捗ファイルへ残す印（{@link #appliedQuizSwaps}）
     * @param map クイズキー → 入れ替えた2つの位置
     */
    private record QuizSwap(String id, Map<String, List<Integer>> map) { }

    /**
     * 選択肢を並べ替えた履歴。古い順に並べる。
     *
     * <ul>
     *   <li>2026-08-26 … `ch60`（Spring Boot）・`ch61`（Open Liberty）・`ch62`（Quarkus）の
     *       確認クイズ36問が、<b>すべて正解が先頭</b>だった（先頭を選び続けるだけで36問正解に
     *       なる）。章ごとに正解を4か所へ3問ずつ散らした。全体の分布は健全に見えていたので、
     *       <b>章単位で数えないと出ない</b>偏りだった。同じ検査で見つかった `ch08`（6問中5問が
     *       4番目）と `ch63`（9問中7問が2番目）も同時に散らした（→ `check_quiz_fairness.py`）。</li>
     * </ul>
     */
    private static final List<QuizSwap> QUIZ_SWAPS = List.of(
            new QuizSwap("quiz-positions-2026-08-26", Map.ofEntries(
                    Map.entry("60-1#1", List.of(0, 2)),
                    Map.entry("60-2#0", List.of(0, 1)),
                    Map.entry("60-2#1", List.of(0, 3)),
                    Map.entry("60-3#0", List.of(0, 2)),
                    Map.entry("60-4#0", List.of(0, 3)),
                    Map.entry("60-4#1", List.of(0, 1)),
                    Map.entry("60-5#0", List.of(0, 3)),
                    Map.entry("60-5#1", List.of(0, 1)),
                    Map.entry("60-6#1", List.of(0, 2)),
                    Map.entry("61-1#0", List.of(0, 1)),
                    Map.entry("61-1#1", List.of(0, 3)),
                    Map.entry("61-2#0", List.of(0, 2)),
                    Map.entry("61-3#0", List.of(0, 3)),
                    Map.entry("61-3#1", List.of(0, 1)),
                    Map.entry("61-4#1", List.of(0, 2)),
                    Map.entry("61-5#1", List.of(0, 2)),
                    Map.entry("61-6#0", List.of(0, 1)),
                    Map.entry("61-6#1", List.of(0, 3)),
                    Map.entry("62-1#0", List.of(0, 2)),
                    Map.entry("62-2#0", List.of(0, 3)),
                    Map.entry("62-2#1", List.of(0, 1)),
                    Map.entry("62-3#1", List.of(0, 2)),
                    Map.entry("62-4#0", List.of(0, 1)),
                    Map.entry("62-4#1", List.of(0, 3)),
                    Map.entry("62-5#0", List.of(0, 1)),
                    Map.entry("62-5#1", List.of(0, 3)),
                    Map.entry("62-6#0", List.of(0, 2)),
                    Map.entry("8-1#0", List.of(3, 0)),
                    Map.entry("8-3#0", List.of(3, 1)),
                    Map.entry("8-9#0", List.of(3, 2)),
                    Map.entry("8-5#0", List.of(3, 0)),
                    Map.entry("63-1#1", List.of(2, 3)),
                    Map.entry("63-3#0", List.of(1, 0)),
                    Map.entry("63-3#1", List.of(1, 2)),
                    Map.entry("63-3#2", List.of(2, 1)),
                    Map.entry("63-4#0", List.of(1, 3)),
                    Map.entry("63-6#0", List.of(1, 0)),
                    Map.entry("63-5#0", List.of(1, 2)))));

    /**
     * 問いそのものを差し替えたクイズの、<b>記録を捨てる</b>キー。
     *
     * <p>選択肢の文を書き換えるだけなら番号の記録はそのまま使える（{@link QuizSwap} も
     * 番号を読み替えるだけ）。しかし問いを別の論点へ差し替えると、残した記録は
     * <b>学習者が見たことのない問い</b>の正誤として扱われる。そこで、差し替えたキーの
     * 選んだ番号・復習の予定・しおりを1回だけ消し、新しい問いとして解き直してもらう。
     * ★や章のクリアは問題の記録にあるので、ここで消しても動かない。</p>
     *
     * @param id   進捗ファイルへ残す印（{@link #appliedQuizResets}）
     * @param keys 記録を捨てるクイズキー
     */
    private record QuizReset(String id, Set<String> keys) { }

    /**
     * 問いを差し替えた履歴。古い順に並べる。
     *
     * <ul>
     *   <li>2026-09-28 … `50-4`#5 と `50-5`#6 が、`50-3`#4・`51-1`#3 とほぼ同じ文面で
     *       同じこと（同じJava 21の配布物を比べるとき何を確かめるか）を問うていた。
     *       それぞれのレッスンが教えた内容（提案・実装・標準仕様の段階、TCKによる適合）を
     *       問う問いに差し替えた。同じ回に、`27-3`#1・#2 が直前の `27-2`#1・#3 と同じ内容
     *       （`REQUIRES_NEW` の動き、長いトランザクションの中の外部呼び出し）だったので、
     *       27-3が教える楽観ロックと再試行の条件を問う問いに差し替えた。</li>
     *   <li>2026-12-26 … 前後のレッスンと同じことを問うていた4問を、別の論点へ差し替えた
     *       （`+=` と {@code StringBuilder}、{@code reversed} の範囲、enumの網羅、表示の
     *       {@code Locale}）。`14-5`#2 は `14-4` の末尾へ新しい問いとして置き、`42-5`#1 は
     *       同じ日の移動で `42-5`#0 になっている（移動を先に適用するので、ここは移動後のキー）。</li>
     *   <li>2027-01-01 … レッスンの内容を組み替えたのに合わせて差し替えた。`3-2`#0 と `52-4`#2 は
     *       元の問いを別のレッスンへ移したあとの空きへ、`29-3`（ログ）・`29-4`（トランザクション）・
     *       `52-4`（デバッグと静的解析）は、いまの解説が教えることを問う問いを置いた。
     *       `52-4` にあったJMHの2問は、`37-1` と `37-4` が同じことを問うているので無くした。</li>
     * </ul>
     */
    private static final List<QuizReset> QUIZ_RESETS = List.of(
            new QuizReset("quiz-rewrite-2026-09-28",
                    Set.of("50-4#5", "50-5#6", "27-3#1", "27-3#2")),
            new QuizReset("quiz-rewrite-2026-12-26",
                    Set.of("14-5#2", "17-4#1", "18-5#1", "42-5#0")),
            new QuizReset("quiz-rewrite-2027-01-01",
                    Set.of("3-2#0", "29-3#0", "29-4#2", "52-4#0", "52-4#1", "52-4#2")));


    /** 適用済みの問題読み替えの印。ファイルへそのまま書き戻す。 */
    private final Set<String> appliedTaskMoves = new LinkedHashSet<>();

    /** 適用済みの読み替えの印。ファイルへそのまま書き戻す。 */
    private final Set<String> appliedQuizMoves = new LinkedHashSet<>();

    /** 適用済みの並べ替えの印（→ {@link QuizSwap}）。ファイルへそのまま書き戻す。 */
    private final Set<String> appliedQuizSwaps = new LinkedHashSet<>();

    /** 適用済みの記録の破棄の印（→ {@link QuizReset}）。ファイルへそのまま書き戻す。 */
    private final Set<String> appliedQuizResets = new LinkedHashSet<>();

    static Map<String, Integer> conceptMigratedRequiredTaskCounts() {
        return CONCEPT_MIGRATED_REQUIRED_TASK_COUNTS;
    }

    /** 進捗JSONから適用済みの印を読み込む。キー読み替えより先に呼ぶ。 */
    void loadAppliedFrom(Map<String, Object> root) {
        for (Object o : MiniJson.list(root, "appliedTaskMoves")) {
            if (o instanceof String s) {
                appliedTaskMoves.add(s);
            }
        }
        for (Object o : MiniJson.list(root, "appliedQuizMoves")) {
            if (o instanceof String s) {
                appliedQuizMoves.add(s);
            }
        }
        for (Object o : MiniJson.list(root, "appliedQuizSwaps")) {
            if (o instanceof String s) {
                appliedQuizSwaps.add(s);
            }
        }
        for (Object o : MiniJson.list(root, "appliedQuizResets")) {
            if (o instanceof String s) {
                appliedQuizResets.add(s);
            }
        }
    }

    /** 適用済みの印を保存用マップへ書き出す。 */
    void writeAppliedTo(Map<String, Object> target) {
        target.put("appliedTaskMoves", new ArrayList<>(appliedTaskMoves));
        target.put("appliedQuizMoves", new ArrayList<>(appliedQuizMoves));
        target.put("appliedQuizSwaps", new ArrayList<>(appliedQuizSwaps));
        target.put("appliedQuizResets", new ArrayList<>(appliedQuizResets));
    }

    /** すべての段を適用済みにする。読み替えるものが無いときと、読み終えたあとに呼ぶ。 */
    void markAllApplied() {
        for (TaskMove move : TASK_MOVES) {
            appliedTaskMoves.add(move.id());
        }
        for (QuizMove move : QUIZ_MOVES) {
            appliedQuizMoves.add(move.id());
        }
        for (QuizSwap swap : QUIZ_SWAPS) {
            appliedQuizSwaps.add(swap.id());
        }
        for (QuizReset reset : QUIZ_RESETS) {
            appliedQuizResets.add(reset.id());
        }
    }

    /** 適用済みの読み替えの印を消す（インポート時に読み込むファイル側の印へ差し替えるため）。 */
    void clearApplied() {
        appliedTaskMoves.clear();
        appliedQuizMoves.clear();
        appliedQuizSwaps.clear();
        appliedQuizResets.clear();
    }

    /**
     * 問いを差し替えたクイズの記録を捨てる（→ {@link QuizReset}）。適用済みの段は飛ばす。
     *
     * @return 1件でも記録を消したら true（呼び出し側で保存を予約する）
     */
    boolean applyQuizResets(Map<String, ?> quizChoices, Map<String, ?> quizPlans,
                            Set<String> quizBookmarks) {
        boolean changed = false;
        for (QuizReset reset : QUIZ_RESETS) {
            if (appliedQuizResets.contains(reset.id())) {
                continue;
            }
            for (String key : reset.keys()) {
                boolean removed = quizChoices.remove(key) != null;
                removed |= quizPlans.remove(key) != null;
                removed |= quizBookmarks.remove(key);
                if (removed) {
                    changed = true;
                }
            }
        }
        return changed;
    }

    /**
     * 記録してある「選んだ番号」を、選択肢を並べ替えたあとの位置へ読み替える。
     *
     * <p>キーの読み替え（{@link #migrateQuizKey}）を済ませたあとの新しいキーで引く。
     * 適用済みの段は飛ばす（二度読み替えると元の位置へ戻ってしまう）。</p>
     */
    int migrateQuizChoice(String key, int choice) {
        int moved = choice;
        for (QuizSwap swap : QUIZ_SWAPS) {
            if (appliedQuizSwaps.contains(swap.id())) {
                continue;
            }
            List<Integer> pair = swap.map().get(key);
            if (pair == null) {
                continue;
            }
            if (moved == pair.get(0)) {
                moved = pair.get(1);
            } else if (moved == pair.get(1)) {
                moved = pair.get(0);
            }
        }
        return moved;
    }

    /** 移したクイズのキーを読み替える。適用済みの段は飛ばし、対象外はそのまま返す。 */
    String migrateQuizKey(String key) {
        String moved = key;
        for (QuizMove move : QUIZ_MOVES) {
            if (!appliedQuizMoves.contains(move.id())) {
                moved = move.map().getOrDefault(moved, moved);
            }
        }
        return moved;
    }

    /** 移した問題のキーを読み替える。適用済みの段は飛ばし、対象外はそのまま返す。 */
    String migrateTaskKey(String key) {
        String moved = migrateKey(key);
        for (TaskMove move : TASK_MOVES) {
            if (!appliedTaskMoves.contains(move.id())) {
                moved = move.map().getOrDefault(moved, moved);
            }
        }
        return moved;
    }
}
