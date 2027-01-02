package jq.progress;

import jq.content.Lesson;
import jq.json.MiniJson;
import jq.progress.ProgressStore.AutomationPurchaseResult;
import jq.progress.ProgressStore.AwaySales;
import jq.progress.ProgressStore.CafeAutomation;
import jq.progress.ProgressStore.CafeAward;
import jq.progress.ProgressStore.CafeDecor;
import jq.progress.ProgressStore.CafeInvestment;
import jq.progress.ProgressStore.CafeItem;
import jq.progress.ProgressStore.CafeItemEffect;
import jq.progress.ProgressStore.CafeLearningProgress;
import jq.progress.ProgressStore.CafeUpgrade;
import jq.progress.ProgressStore.Cleared;
import jq.progress.ProgressStore.DecorResult;
import jq.progress.ProgressStore.ExpansionResult;
import jq.progress.ProgressStore.FrontierResult;
import jq.progress.ProgressStore.InvestmentPurchaseResult;
import jq.progress.ProgressStore.ItemPurchaseResult;
import jq.progress.ProgressStore.PassiveSalesResult;
import jq.progress.ProgressStore.PurchaseResult;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.UnaryOperator;

/**
 * Java Café の経済。売上・設備・アイテム・自動営業・店舗網・系統覚醒・ラッシュ・VIP・終盤プロジェクトの状態と規則を持つ。
 *
 * <p>学習の記録（★・提出回数・ヒントの使用・クリアした日）は {@link LearningRecord} 越しに
 * <b>読むだけ</b>で、書き換えることはない。同期は呼び出し元の {@link ProgressStore} が受け持つ。</p>
 *
 * <p>v40 大刷新:
 * <ul>
 *   <li>全8編の最後までインフレが止まらない16段構成（店構え16段・設備5系統×16段・自動営業16段・最大2,048店舗）。</li>
 *   <li>複利ブランド倍率＋全5系統バランス覚醒により、500コインから京（10^16〜10^17）レンジまで痛快に成長。</li>
 *   <li>満席ラッシュ、VIP客、復習ブースト、同時発動ボーナス、超大当たり昇格、全8編制覇レリックなど全29種のスペシャルアイテム。</li>
 *   <li>「放置が学習を追い越さない」「復習が新規を追い越さない」「取り返しのつかない要素を作らない」の教育原則はすべて維持。</li>
 * </ul></p>
 */
final class CafeEconomy {

    interface Saver {
        void soon();

        void eventually();
    }

    private final LearningRecord learningRecord;
    private final Saver saver;

    CafeEconomy(LearningRecord learningRecord, Saver saver) {
        this.learningRecord = learningRecord;
        this.saver = saver;
    }

    private static final int CAFE_ECONOMY_VERSION = 50;
    /**
     * コーヒー1杯の値段。お客さん1人が買うのも、問題1問で売れるのも、同じこの1杯で数える。
     * 値段を最小の1コインにし、問題1問では500杯単位でまとめて売れることにしてある。
     */
    private static final int CUP_PRICE = 1;
    /** 問題の注文をまとめる単位。杯数はすべてこの倍数なので、章ボーナスの端数もこの単位で切り上げる。 */
    private static final long CUPS_PER_BATCH = 500L;
    private static final int MAX_CAFE_STORES = 2_048;

    /** 複利ブランド倍率の初回クリア1問あたり伸び率（0.25%/問の複利 + 0.8%/問の線形基礎）。 */
    private static final double FIRST_CLEAR_BRAND_COMPOUND_RATE = 1.0025;
    private static final long FIRST_CLEAR_BRAND_LINEAR_BP = 80L;
    /** 復習1問あたりのブランド伸び率（復習ノート×4でも初回クリアを下回る）。 */
    private static final double REVIEW_BRAND_COMPOUND_RATE = 1.0002;
    private static final long REVIEW_BRAND_LINEAR_BP = 10L;
    /** 復習で戻せる自動売上の枠の上限（問題数ぶん）。 */
    private static final int MAX_REVIEW_PASSIVE_CREDITS = 5;
    private static final int TASK_COMBO_INTERVAL = 5;
    /**
     * VIP客が来る割合（千分率）。報酬のたびに抽選し、いつ来るかは予告しない。
     *
     * <p>「8問ごと・ヒントなしなら×4」だった頃は、来る回が分かるので、簡単な問題を回したりヒントを
     * 我慢したりするほうが得だった。学習の進め方をカフェが左右しないよう、抽選にして差も付けない。</p>
     */
    private static final int VIP_GUEST_CHANCE_PER_MILLE = 125;
    /**
     * 大当たりが連鎖する割合（%）。
     *
     * <p>これに1回ごとの倍率（×3）を掛けた値が1を超えると平均が定まらず、めったに起きない長い連鎖が全員の
     * 平均を決めてしまう。{@code tools/simulate-cafe.sh} が、1未満であることを見る。</p>
     */
    private static final int LUCKY_CHAIN_PERCENT = 20;
    /** 連鎖の打ち切り。計算を終わらせるためだけのもので、ふつうは届かない。 */
    private static final int MAX_LUCKY_CHAIN = 200;
    private static final int RUSH_TRIGGER_TASKS = 3;
    private static final int RUSH_DURATION_TASKS = 3;

    /** 未発見アイテムのヒント: 最初の数・何個見つけるごとに1つ増えるか・上限。 */
    private static final int ITEM_HINTS_START = 3;
    private static final int ITEM_HINTS_STEP = 2;
    private static final int ITEM_HINTS_MAX = 6;

    /** アイテム解放しきい値。序盤〜終盤まで自然な学習で出会える設定。 */
    private static final int CONBO_STARS_UNLOCK = 20;
    private static final int SAME_DAY_UNLOCK = 5;
    private static final int STREAK_UNLOCK_DAYS = 3;
    private static final int STREAK_FALLBACK_REVIEWS = 15;
    private static final int RUSH_UNLOCK_STARS = 45;
    private static final int REVIEW_BOOST_UNLOCK_TASKS = 10;
    private static final int REVIEW_MASTERY_ITEM_TASKS = 120;
    private static final int FLAWLESS_ITEM_RUN = 20;
    private static final int OVERCOME_UNLOCK_TASKS = 3;
    private static final int QUIZ_STREAK_ITEM_RUN = 8;

    /** ラッキーコイン解放抽選: 正解ごと3%（千分率30）、30回で必ず確定解放（天井）。 */
    private static final int LUCKY_COIN_UNLOCK_CHANCE_PER_MILLE = 30;
    private static final long LUCKY_COIN_UNLOCK_GUARANTEE_DRAWS = 30L;

    /** 復習報酬の基本割合と上限（素の金額で初回クリア100%を超えない不変条件）。 */
    /** 感謝の手紙で1問ごとに届くコインの、倍率を掛ける前の下限と上限。 */
    private static final double THANKS_MIN_CASH = 1.6e16;
    private static final double THANKS_MAX_CASH = 8e17;

    private static final int REVIEW_REWARD_PERCENT = 50;
    private static final int REVIEW_EARLY_REWARD_PERCENT = 12;
    private static final int REVIEW_EARLY_REWARD_TASKS_PER_DAY = 6;
    private static final int REVIEW_REWARD_MAX_PERCENT = 96;

    /** 自動売上の上限（次の★まで学習5回分）。 */
    private static final int PASSIVE_CASH_CAP_BASIS_POINTS = 50_000;

    /**
     * カフェ以外の画面を見ている間は絵が動かないので、この間隔で各店舗に1人来たことにする。
     *
     * お客さんは1人1杯。問題1問は1店舗あたり500杯以上なので、10分解いていても1問売上の3%に届かない。
     * 受け取った額は自動売上と同じ枠に入れるので、放置で稼げる最大額は、お客さんがいても増えない。
     */
    private static final long AWAY_GUEST_INTERVAL_MILLIS = 45_000L;
    /** 絵の中の会計は、早くても3秒近く空く。それより速い連絡には払わない。 */
    private static final long MIN_GUEST_INTERVAL_NANOS = 2_000_000_000L;

    /**
     * 終盤の大型プロジェクト。★600から15問ごとに解放する。完了するたび、全報酬がさらに×1.22になる。
     *
     * <p>足し算（+15%ずつ）だと、段を重ねるほど1段の値打ちが薄れ、いちばん最後に伸びが止まる。掛け算なら、
     * 最後の段まで同じ手応えで、ほかの倍率とも掛け合わさる。価格は1段ごとに×1.7で、伸び（×1.22）より速く上げてある。</p>
     */
    private static final int ENDGAME_INVESTMENT_START_STARS = 585;
    private static final int ENDGAME_INVESTMENT_STAR_INTERVAL = 15;
    private static final double ENDGAME_INVESTMENT_BASE_COST = 8e15;
    private static final double ENDGAME_INVESTMENT_STEP = 1.7;
    private static final double ENDGAME_INVESTMENT_MULTIPLIER = 1.22;

    /**
     * ★の進行に応じて広がる店舗上限。表の段と段の間も、{@link #STORE_UNLOCK_INTERVAL} 問ごとに少しずつ広がる。
     *
     * <p>段のときだけ広げると、中盤からは段が60問近く空き、コインがあるのに何も買えない学習が40問続くことがあった。</p>
     */
    private static final int[] STORE_UNLOCK_STARS =
            {4, 18, 40, 75, 115, 164, 218, 278, 338, 397, 457, 518, 580, 648, 720, 800};
    private static final int[] STORE_LIMITS =
            {2, 4, 8, 14, 24, 40, 68, 115, 190, 310, 500, 800, 1_280, 1_600, 1_850, MAX_CAFE_STORES};
    private static final int STORE_UNLOCK_INTERVAL = 10;

    /** 5店からの出店費（店舗数の累乗）。 */
    private static final double EXPANSION_COST_BASE = 1_200.0;
    private static final double EXPANSION_COST_EXPONENT = 4.15;

    private static final String[] MAIN_TRACKS = {"sales", "cups", "chapter", "tips", "review"};
    private static final long MAX_PASSIVE_TICK_MILLIS = 10_000L;

    /**
     * 残高などの「貯まるコイン」は double で持つ。long だと約922京で止まり、教材やアイテムを足すたびに
     * 倍率を下げて上限を避けることになっていた（経済の版43〜46）。2^53（約9,007兆）までは1コインも狂わず、
     * その先も15桁は正しい。
     */
    private double cafeCash;
    private long cafeCups;
    private double cafeLifetimeCash;
    private long cafeRewardSequence;
    private long cafeLuckyCoinUnlockSeed = ThreadLocalRandom.current().nextLong();
    private long cafeLuckyCoinUnlockDrawCount;
    private long cafeTaskRewardCount;
    private double cafePassiveCashSinceTask;
    private int cafeReviewPassiveCredits;
    private int cafeStores = 1;
    private int cafeInvestmentLevel;
    /** うわさの伝書バトを持っている間に出た大当たりの数。連鎖は、1回ごとに1つ足す。 */
    private long cafeLuckyGrowth;
    /** 満席ラッシュのチャージ数（0〜2）と残りラッシュ問数（0〜3）。 */
    private int cafeRushCharge;
    private int cafeRushRemaining;
    /**
     * Javaマイスターの王冠で、復習でも動くコンボとラッシュ。新しい問題とは別に数える。
     * 一緒に数えると、復習で貯めて、大きく当たる回を新しい問題に合わせられてしまう。
     */
    private int cafeReviewCombo;
    private int cafeReviewRushCharge;
    private int cafeReviewRushRemaining;
    /** 復習ブーストブレンドの点灯状態（次の初回クリア問題に×2）。 */
    private boolean cafeReviewBoostReady;

    private final Set<String> cafeUpgrades = new LinkedHashSet<>();
    private final Set<String> cafeAutomationUpgrades = new LinkedHashSet<>();
    private final Set<String> cafeItems = new LinkedHashSet<>();
    private final Set<String> cafeSeenItems = new LinkedHashSet<>();
    /** 買った店の外の飾りと、いま置いてある物（場所 → 飾り）。売上の計算には使わない。 */
    private final Set<String> cafeDecor = new LinkedHashSet<>();
    private final Map<String, String> cafePlacedDecor = new LinkedHashMap<>();
    /**
     * 模様替えで前の見た目に戻した所（場所 → 店のランクか設備のLv.）。無い場所は、いちばん新しい物を出す。
     * 設備は、同じ系統の新しい物を買うとそれが置かれるので、ここから消える。
     * 変わるのは店の絵だけで、売上の計算には使わない。
     */
    private final Map<String, Integer> cafeLooks = new LinkedHashMap<>();
    /** 店の見た目を最後に選んだときの、実際のランク。これより上がったら、新しい店を一度見せる。 */
    private int cafeShopLookRank;
    private final Set<String> cafeAchievements = new LinkedHashSet<>();
    /** いまの教材を全部解いたときの★の数。教材側から知らされるまでは上限なしとして扱う（保存しない）。 */
    private int reachableStars = Integer.MAX_VALUE;
    /** 全問制覇のあとに開いた店の数と、工事中かどうか、着工してから正解した（違う）問題。 */
    private int cafeFrontierOpened;
    private boolean cafeFrontierBuilding;
    private final Set<String> cafeFrontierTasks = new LinkedHashSet<>();
    private int cafeQuizFirstStreak;
    private final Set<String> cafeMasteryTaskRun = new LinkedHashSet<>();
    private final Set<String> cafeQuizMasteryRun = new LinkedHashSet<>();
    private final Set<String> cafeMasteryTasks = new LinkedHashSet<>();
    /** クリアした後の提出で失敗した問題。クリアまでの失敗は、クリア記録の提出回数で分かるので入れない。 */
    private final Set<String> cafeStumbledTasks = new LinkedHashSet<>();
    /** 一度失敗したあと、別の日に失敗せずに正解した問題（粘りのドリッパーの解放条件）。 */
    private final Set<String> cafeOvercomeTasks = new LinkedHashSet<>();
    /** いまの提出で初めて克服した問題。直後の報酬で粘りのドリッパーを効かせるためだけに持ち、保存しない。 */
    private String cafeJustOvercame = "";
    private String cafeMasteryDay = "";
    private final Set<String> cafeMasteryDayTasks = new LinkedHashSet<>();
    private String cafeReviewPaidDay = "";
    private final Set<String> cafeReviewPaidTasks = new LinkedHashSet<>();
    private int cafeReviewEarlyPaid;
    private final Set<String> rewardedQuizzes = new LinkedHashSet<>();
    /**
     * レッスン → その問題を最後にクリアした時点の、クイズ1問ぶんのチップ（運で増えるぶんは除く）。
     * 後から答えても、これより多くは払わない。答えた時点の売上だけで払っていた頃は、クイズを最後まで
     * 残すほど得だった（全部残すと生涯コインが3倍以上になった）。
     */
    private final Map<String, Double> cafeQuizTips = new LinkedHashMap<>();
    /** チップの記録が無い（経済の版46まで）。終えたレッスンのチップを、次に売上を計算できるときに決める。 */
    private boolean cafeQuizTipsMissing;
    private final Set<String> rewardedChapters = new LinkedHashSet<>();
    private String cafePassiveSessionId;
    private long cafePassiveLastTickNanos;
    private double cafePassiveRemainder;
    private long cafeLastGuestNanos;
    private boolean cafeGuestServed;
    /** カフェ以外の画面にいる間の売上。次にカフェへ入ったときに知らせて、0へ戻す（残高には入れてある）。 */
    private double cafeAwayAutoCash;
    private double cafeAwayGuestCash;
    private long cafeAwayGuests;
    /** 次のお客さんが来るまでに過ぎた時間。 */
    private long cafeAwayMillis;

    // ------------------------------------------------- 学習側から届くできごと

    CafeAward noteQuizAnswered(String quizKey, boolean correct, boolean firstAnswer,
                               CafeLearningProgress learning) {
        if (!firstAnswer) {
            return CafeAward.NONE;
        }
        cafeQuizFirstStreak = correct ? cafeQuizFirstStreak + 1 : 0;
        syncPartAchievements(learning);
        refreshCafeAchievements();
        settleMissingQuizTips(learning);
        return correct ? rewardQuiz(quizKey, learning) : CafeAward.NONE;
    }

    boolean noteQuizReviewAnswered(String quizKey, boolean correct) {
        if (!correct) {
            if (cafeQuizMasteryRun.isEmpty()) {
                return false;
            }
            cafeQuizMasteryRun.clear();
            return true;
        }
        if (!cafeQuizMasteryRun.add(quizKey)) {
            return false;
        }
        refreshCafeAchievements();
        return true;
    }

    /**
     * @param cleanOnAnotherDay 前に解いた（未クリアなら前に失敗した）のとは別の日に、その日は一度も
     *                          失敗せずに正解したか。クリア済みなら復習からの提出だけを数える
     */
    boolean noteReviewSubmission(
            String taskKey, boolean passed, boolean alreadyCleared, boolean cleanOnAnotherDay) {
        boolean changed = false;
        cafeJustOvercame = "";
        if (!passed && alreadyCleared) {
            changed |= cafeStumbledTasks.add(taskKey);
        }
        if (cleanOnAnotherDay && (!alreadyCleared || cafeStumbledTasks.contains(taskKey)
                || learningRecord.cleared(taskKey).attempts() > 1)
                && cafeOvercomeTasks.add(taskKey)) {
            cafeJustOvercame = taskKey;
            refreshCafeAchievements();
            changed = true;
        }
        if (passed) {
            changed |= drawLuckyCoinUnlock();
        }
        if (!passed || !alreadyCleared) {
            if (!passed && !cafeMasteryTaskRun.isEmpty()) {
                cafeMasteryTaskRun.clear();
                changed = true;
            }
            return changed;
        }

        String today = LearningDay.todayText();
        if (!today.equals(cafeMasteryDay)) {
            cafeMasteryDay = today;
            cafeMasteryDayTasks.clear();
        }
        cafeMasteryTaskRun.add(taskKey);
        cafeMasteryTasks.add(taskKey);
        cafeMasteryDayTasks.add(taskKey);
        cafeReviewPassiveCredits =
                Math.min(MAX_REVIEW_PASSIVE_CREDITS, cafeReviewPassiveCredits + 1);
        if (ownedItemWithEffect("review_next_boost") != null) {
            cafeReviewBoostReady = true;
        }
        refreshCafeAchievements();
        return true;
    }

    // ------------------------------------------------------------ 読み書き

    private static long longOf(Map<String, Object> map, String key, long fallback) {
        Object value = map.get(key);
        return value instanceof Number n ? Math.max(0L, n.longValue()) : fallback;
    }

    /** 負の値も取りうる64bit整数（乱数シードなど）をそのまま読む。 */
    private static long signedLongOf(Map<String, Object> map, String key, long fallback) {
        Object value = map.get(key);
        return value instanceof Number n ? n.longValue() : fallback;
    }

    /** コインの額。上限は、計算が無限大にならないためだけのもの。 */
    private static double coinsOf(Map<String, Object> map, String key, double fallback) {
        Object value = map.get(key);
        return value instanceof Number n ? coins(Math.max(0.0, n.doubleValue())) : fallback;
    }

    void loadFrom(Map<String, Object> root, UnaryOperator<String> taskKeyMigration,
                  Set<String> answeredQuizzes) {
        Map<String, Object> cafe = MiniJson.obj(root, "cafe");
        cafeCash = coinsOf(cafe, "cash", 0);
        cafeCups = longOf(cafe, "cups", 0);
        if (MiniJson.intOf(cafe, "economyVersion", 1) < 42) {
            cafeCups = saturatedMultiply(cafeCups, 500L);   // 1杯を500コインから1コインへ数え直した
        }
        cafeLifetimeCash = cafe.containsKey("lifetimeCash")
                ? coinsOf(cafe, "lifetimeCash", cafeCash)
                : Math.max(cafeCash, (double) cafeCups * CUP_PRICE);
        cafeRewardSequence = longOf(cafe, "rewardSequence", 0);
        cafeLuckyCoinUnlockSeed = signedLongOf(
                cafe, "luckyCoinUnlockSeed", cafeLuckyCoinUnlockSeed);
        cafeLuckyCoinUnlockDrawCount = Math.max(
                0L, longOf(cafe, "luckyCoinUnlockDrawCount", 0));
        cafeTaskRewardCount = longOf(cafe, "taskRewardCount", learningRecord.clearedTaskCount());
        cafePassiveCashSinceTask = coinsOf(cafe, "passiveCashSinceTask", 0);
        cafeReviewPassiveCredits = Math.min(MAX_REVIEW_PASSIVE_CREDITS,
                Math.max(0, MiniJson.intOf(cafe, "reviewPassiveCredits", 0)));
        cafeAwayAutoCash = coinsOf(cafe, "awayAutoCash", 0);
        cafeAwayGuestCash = coinsOf(cafe, "awayGuestCash", 0);
        cafeAwayGuests = longOf(cafe, "awayGuests", 0);
        cafeAwayMillis = Math.min(AWAY_GUEST_INTERVAL_MILLIS, longOf(cafe, "awayMillis", 0));
        cafeStores = Math.min(MAX_CAFE_STORES,
                Math.max(1, MiniJson.intOf(cafe, "storeCount", 1)));
        cafeInvestmentLevel = Math.min(1_000,
                Math.max(0, MiniJson.intOf(cafe, "investmentLevel", 0)));
        cafeLuckyGrowth = longOf(cafe, "luckyGrowth", 0);
        cafeRushCharge = Math.min(RUSH_TRIGGER_TASKS,
                Math.max(0, MiniJson.intOf(cafe, "rushCharge", 0)));
        cafeRushRemaining = Math.min(RUSH_DURATION_TASKS,
                Math.max(0, MiniJson.intOf(cafe, "rushRemaining", 0)));
        cafeReviewCombo = Math.min(TASK_COMBO_INTERVAL - 1,
                Math.max(0, MiniJson.intOf(cafe, "reviewCombo", 0)));
        cafeReviewRushCharge = Math.min(RUSH_TRIGGER_TASKS,
                Math.max(0, MiniJson.intOf(cafe, "reviewRushCharge", 0)));
        cafeReviewRushRemaining = Math.min(RUSH_DURATION_TASKS,
                Math.max(0, MiniJson.intOf(cafe, "reviewRushRemaining", 0)));
        cafeReviewBoostReady = Boolean.TRUE.equals(cafe.get("reviewBoostReady"));
        int economyVersion = MiniJson.intOf(cafe, "economyVersion", 1);
        if (economyVersion < 2) {
            cafeCash *= 50L;
        }
        for (Object o : MiniJson.list(cafe, "ownedUpgrades")) {
            if (o instanceof String s && CafeCatalog.isKnownUpgrade(s)) {
                cafeUpgrades.add(s);
            }
        }
        for (Object o : MiniJson.list(cafe, "ownedAutomation")) {
            if (o instanceof String s && CafeCatalog.isKnownAutomation(s)) {
                cafeAutomationUpgrades.add(s);
            }
        }
        for (Object o : MiniJson.list(cafe, "ownedItems")) {
            if (o instanceof String s && CafeCatalog.isKnownItem(s)) {
                cafeItems.add(s);
            }
        }
        for (Object o : MiniJson.list(cafe, "seenItems")) {
            if (o instanceof String s && CafeCatalog.isKnownItem(s)) {
                cafeSeenItems.add(s);
            }
        }
        for (Object o : MiniJson.list(cafe, "ownedDecor")) {
            if (o instanceof String s && CafeCatalog.decorOf(s) != null) {
                cafeDecor.add(s);
            }
        }
        Map<String, Object> placedDecor = MiniJson.obj(cafe, "placedDecor");
        for (String slot : CafeCatalog.DECOR_SLOTS.keySet()) {
            if (placedDecor.get(slot) instanceof String s && cafeDecor.contains(s)
                    && CafeCatalog.decorOf(s).slot().equals(slot)) {
                cafePlacedDecor.put(slot, s);
            }
        }
        Map<String, Object> looks = MiniJson.obj(cafe, "looks");
        for (String slot : CafeCatalog.LOOK_SLOTS) {
            int tier = MiniJson.intOf(looks, slot, 0);
            if (tier > 0) {
                cafeLooks.put(slot, tier);
            }
        }
        cafeShopLookRank = MiniJson.intOf(cafe, "shopLookRank", 0);
        for (Object o : MiniJson.list(cafe, "achievements")) {
            if (o instanceof String s && CafeCatalog.ACHIEVEMENT_NOTES.containsKey(s)) {
                cafeAchievements.add(s);
            }
        }
        cafeFrontierOpened = Math.max(0, Math.min(CafeCatalog.FRONTIER.size(),
                MiniJson.intOf(cafe, "frontierOpened", 0)));
        cafeFrontierBuilding = Boolean.TRUE.equals(cafe.get("frontierBuilding")) && nextFrontier() != null;
        for (Object o : MiniJson.list(cafe, "frontierTasks")) {
            if (o instanceof String s) {
                cafeFrontierTasks.add(taskKeyMigration.apply(s));
            }
        }
        cafeQuizFirstStreak = MiniJson.intOf(cafe, "quizFirstStreak", 0);
        for (Object o : MiniJson.list(cafe, "masteryTaskRun")) {
            if (o instanceof String s) {
                cafeMasteryTaskRun.add(taskKeyMigration.apply(s));
            }
        }
        for (Object o : MiniJson.list(cafe, "quizMasteryRun")) {
            if (o instanceof String s) {
                cafeQuizMasteryRun.add(ProgressStore.migrateKey(s));
            }
        }
        for (Object o : MiniJson.list(cafe, "masteryTasks")) {
            if (o instanceof String s) {
                cafeMasteryTasks.add(taskKeyMigration.apply(s));
            }
        }
        for (Object o : MiniJson.list(cafe, "stumbledTasks")) {
            if (o instanceof String s) {
                cafeStumbledTasks.add(taskKeyMigration.apply(s));
            }
        }
        for (Object o : MiniJson.list(cafe, "overcomeTasks")) {
            if (o instanceof String s) {
                cafeOvercomeTasks.add(taskKeyMigration.apply(s));
            }
        }
        cafeReviewPaidDay = MiniJson.str(cafe, "reviewPaidDay", "");
        for (Object o : MiniJson.list(cafe, "reviewPaidTasks")) {
            if (o instanceof String s2) {
                cafeReviewPaidTasks.add(taskKeyMigration.apply(s2));
            }
        }
        cafeReviewEarlyPaid = Math.max(0, MiniJson.intOf(cafe, "reviewEarlyPaid", 0));
        cafeMasteryDay = MiniJson.str(cafe, "masteryDay", "");
        for (Object o : MiniJson.list(cafe, "masteryDayTasks")) {
            if (o instanceof String s) {
                cafeMasteryDayTasks.add(taskKeyMigration.apply(s));
            }
        }
        for (Object o : MiniJson.list(cafe, "rewardedQuizzes")) {
            if (o instanceof String s) {
                rewardedQuizzes.add(s);
            }
        }
        // 問いを差し替えた・別の場所へ移したクイズの番号には、いま別の問いがある。
        // 回答の記録が無い番号は「まだ答えていない」なので、初回のチップを払えるようにする
        rewardedQuizzes.retainAll(answeredQuizzes);
        MiniJson.obj(cafe, "quizTips").forEach((lessonId, tip) -> {
            if (tip instanceof Number n) {
                cafeQuizTips.put(lessonId, n.doubleValue());
            }
        });
        cafeQuizTipsMissing = !cafe.containsKey("quizTips");
        for (Object o : MiniJson.list(cafe, "rewardedChapters")) {
            if (o instanceof String s) {
                rewardedChapters.add(s);
            }
        }
    }

    void migrateFromLearning() {
        cafeCups = learningRecord.clearedTaskCount() * 12L * CUPS_PER_BATCH;
        cafeCash = cafeCups * CUP_PRICE;
        cafeLifetimeCash = cafeCash;
        cafeTaskRewardCount = learningRecord.clearedTaskCount();
    }

    Map<String, Object> toJson() {
        Map<String, Object> cafe = new LinkedHashMap<>();
        cafe.put("economyVersion", CAFE_ECONOMY_VERSION);
        cafe.put("cash", cafeCash);
        cafe.put("cups", cafeCups);
        cafe.put("lifetimeCash", cafeLifetimeCash);
        cafe.put("rewardSequence", cafeRewardSequence);
        cafe.put("luckyCoinUnlockSeed", cafeLuckyCoinUnlockSeed);
        cafe.put("luckyCoinUnlockDrawCount", cafeLuckyCoinUnlockDrawCount);
        cafe.put("taskRewardCount", cafeTaskRewardCount);
        cafe.put("passiveCashSinceTask", cafePassiveCashSinceTask);
        cafe.put("reviewPassiveCredits", cafeReviewPassiveCredits);
        cafe.put("awayAutoCash", cafeAwayAutoCash);
        cafe.put("awayGuestCash", cafeAwayGuestCash);
        cafe.put("awayGuests", cafeAwayGuests);
        cafe.put("awayMillis", cafeAwayMillis);
        cafe.put("storeCount", cafeStores);
        cafe.put("investmentLevel", cafeInvestmentLevel);
        cafe.put("luckyGrowth", cafeLuckyGrowth);
        cafe.put("rushCharge", cafeRushCharge);
        cafe.put("rushRemaining", cafeRushRemaining);
        cafe.put("reviewCombo", cafeReviewCombo);
        cafe.put("reviewRushCharge", cafeReviewRushCharge);
        cafe.put("reviewRushRemaining", cafeReviewRushRemaining);
        cafe.put("reviewBoostReady", cafeReviewBoostReady);
        cafe.put("ownedUpgrades", new ArrayList<>(cafeUpgrades));
        cafe.put("ownedAutomation", new ArrayList<>(cafeAutomationUpgrades));
        cafe.put("ownedItems", new ArrayList<>(cafeItems));
        cafe.put("seenItems", new ArrayList<>(cafeSeenItems));
        cafe.put("ownedDecor", new ArrayList<>(cafeDecor));
        cafe.put("placedDecor", new LinkedHashMap<>(cafePlacedDecor));
        cafe.put("looks", new LinkedHashMap<>(cafeLooks));
        cafe.put("shopLookRank", cafeShopLookRank);
        cafe.put("achievements", new ArrayList<>(cafeAchievements));
        cafe.put("frontierOpened", cafeFrontierOpened);
        cafe.put("frontierBuilding", cafeFrontierBuilding);
        cafe.put("frontierTasks", new ArrayList<>(cafeFrontierTasks));
        cafe.put("quizFirstStreak", cafeQuizFirstStreak);
        cafe.put("masteryTaskRun", new ArrayList<>(cafeMasteryTaskRun));
        cafe.put("quizMasteryRun", new ArrayList<>(cafeQuizMasteryRun));
        cafe.put("masteryTasks", new ArrayList<>(cafeMasteryTasks));
        cafe.put("stumbledTasks", new ArrayList<>(cafeStumbledTasks));
        cafe.put("overcomeTasks", new ArrayList<>(cafeOvercomeTasks));
        cafe.put("reviewPaidDay", cafeReviewPaidDay);
        cafe.put("reviewPaidTasks", new ArrayList<>(cafeReviewPaidTasks));
        cafe.put("reviewEarlyPaid", cafeReviewEarlyPaid);
        cafe.put("masteryDay", cafeMasteryDay);
        cafe.put("masteryDayTasks", new ArrayList<>(cafeMasteryDayTasks));
        cafe.put("rewardedQuizzes", new ArrayList<>(rewardedQuizzes));
        if (!cafeQuizTipsMissing) {   // まだ決めていないうちに保存しても、次に読んだときに決められるよう書かない
            cafe.put("quizTips", new LinkedHashMap<>(cafeQuizTips));
        }
        cafe.put("rewardedChapters", new ArrayList<>(rewardedChapters));
        return cafe;
    }

    void reset() {
        cafeCash = 0;
        cafeCups = 0;
        cafeLifetimeCash = 0;
        cafeRewardSequence = 0;
        cafeLuckyCoinUnlockSeed = ThreadLocalRandom.current().nextLong();
        cafeLuckyCoinUnlockDrawCount = 0;
        cafeTaskRewardCount = 0;
        cafePassiveCashSinceTask = 0;
        cafeReviewPassiveCredits = 0;
        cafeStores = 1;
        cafeInvestmentLevel = 0;
        cafeLuckyGrowth = 0;
        cafeRushCharge = 0;
        cafeRushRemaining = 0;
        cafeReviewCombo = 0;
        cafeReviewRushCharge = 0;
        cafeReviewRushRemaining = 0;
        cafeReviewBoostReady = false;
        cafeUpgrades.clear();
        cafeAutomationUpgrades.clear();
        cafeItems.clear();
        cafeSeenItems.clear();
        cafeDecor.clear();
        cafePlacedDecor.clear();
        cafeLooks.clear();
        cafeShopLookRank = 0;
        cafeAchievements.clear();
        cafeFrontierOpened = 0;
        cafeFrontierBuilding = false;
        cafeFrontierTasks.clear();
        cafeQuizFirstStreak = 0;
        cafeMasteryTaskRun.clear();
        cafeQuizMasteryRun.clear();
        cafeMasteryTasks.clear();
        cafeStumbledTasks.clear();
        cafeOvercomeTasks.clear();
        cafeMasteryDay = "";
        cafeMasteryDayTasks.clear();
        cafeReviewPaidDay = "";
        cafeReviewPaidTasks.clear();
        cafeReviewEarlyPaid = 0;
        rewardedQuizzes.clear();
        cafeQuizTips.clear();
        cafeQuizTipsMissing = false;
        rewardedChapters.clear();
        cafePassiveSessionId = null;
        cafePassiveLastTickNanos = 0;
        cafePassiveRemainder = 0;
        cafeGuestServed = false;
        clearAwaySales();
        cafeAwayMillis = 0;
    }

    Object toClientJson(CafeLearningProgress learning) {
        if (syncPartAchievements(learning) | settleMissingQuizTips(learning)) {
            saver.soon();
        }
        CafeCatalog.CafeLevel level = currentShop();
        CafeCatalog.CafeLevel nextLevel = level.level() < CafeCatalog.LEVELS.size()
                ? CafeCatalog.LEVELS.get(level.level())
                : null;
        long orderCups = cupsPerNetworkOrderWithUpgrades();
        long brandMultiplierBasisPoints = cafeBrandMultiplierBasisPoints(learning);
        int minRank = minEquipmentRank();
        CafeCatalog.SynergyTier synergy = CafeCatalog.synergyForMinRank(minRank);
        CafeCatalog.SynergyTier nextSynergy = CafeCatalog.nextSynergyForMinRank(minRank);
        int nextSynergyMissing = nextSynergy == null ? 0 : tracksBelowRank(nextSynergy.minRank());

        boolean maximumNetwork = cafeStores >= MAX_CAFE_STORES;
        int progressStoreLimit = currentCafeStoreLimit();
        boolean canExpandNetwork = !maximumNetwork && cafeStores < progressStoreLimit;
        Map<String, Object> cafe = new LinkedHashMap<>();
        cafe.put("cash", cafeCash);
        cafe.put("cups", cafeCups);
        cafe.put("lifetimeCash", cafeLifetimeCash);
        cafe.put("taskRewardCount", cafeTaskRewardCount);
        cafe.put("cupPrice", CUP_PRICE);
        cafe.put("level", level.level());
        cafe.put("levelTitle", level.title());
        cafe.put("levelThreshold", level.threshold());
        cafe.put("nextLevelStars", nextLevel == null ? null : nextLevel.threshold());
        // 「カフェの歩み」に並べる全ランクの称号と必要★
        List<Object> levels = new ArrayList<>();
        for (CafeCatalog.CafeLevel each : CafeCatalog.LEVELS) {
            levels.add(Map.of("level", each.level(), "title", each.title(), "threshold", each.threshold()));
        }
        for (CafeCatalog.FrontierShop each : CafeCatalog.FRONTIER) {     // ★では開かないので、必要★は渡さない
            levels.add(Map.of("level", each.shop().level(), "title", each.shop().title(), "frontier", true));
        }
        cafe.put("levels", levels);
        cafe.put("allCleared", allCleared());
        cafe.put("frontier", frontierToClientJson());
        cafe.put("cupsPerOrder", level.cupsPerOrder());
        cafe.put("orderCups", orderCups);
        double nextOrderCash = cafeCashForCups(orderCups, learning);
        cafe.put("nextOrderCash", nextOrderCash);
        double usualTaskCash = usualTaskCash(learning);
        cafe.put("usualTaskCash", usualTaskCash);
        cafe.put("effectiveStores", effectiveStoreCount());
        cafe.put("passiveCashPerMinute", cafePassiveCashPerMinute(learning));
        double passiveCap = cafePassiveCashCap(learning);
        cafe.put("passiveCashCap", passiveCap);
        double passiveSpent = Math.max(0.0, cafePassiveCashSinceTask
                - usualTaskCash * cafeReviewPassiveCredits);
        cafe.put("passiveCashRemaining", Math.max(0.0, passiveCap - passiveSpent));
        CafeAutomation activeAutomation = currentCafeAutomation();
        cafe.put("passiveRateBasisPoints", activeAutomation == null
                ? 0 : activeAutomation.rateBasisPointsPerMinute());

        // 設備のうち、全報酬へ掛かるのは販売戦略系統のみ（check invariant維持）
        cafe.put("bonusPercent", cafeSalesBonusPercent());
        cafe.put("salesBonusPercent", cafeSalesBonusPercent());
        cafe.put("reviewBonusPercent", cafeReviewBonusPercent());
        cafe.put("reviewRewardPercent", REVIEW_REWARD_PERCENT);
        cafe.put("reviewEarlyRewardPercent", REVIEW_EARLY_REWARD_PERCENT);
        cafe.put("reviewEarlyRewardPerDay", REVIEW_EARLY_REWARD_TASKS_PER_DAY);
        cafe.put("reviewEarlyRewardLeft", reviewEarlyRewardLeft());
        cafe.put("extraCups", cafeExtraCups());
        cafe.put("chapterBonusPercent", cafeChapterBonusPercent());
        cafe.put("quizTipPercent", cafeQuizTipPercent());
        cafe.put("clearedChapters", learning.clearedChapters());
        cafe.put("masteredChapterTasks", learning.masteredChapterTasks());
        cafe.put("brandMultiplierBasisPoints", brandMultiplierBasisPoints);
        cafe.put("reviewBrandBasisPoints", cafeReviewBrandBasisPoints());
        cafe.put("reviewedTasks", cafeMasteryTasks.size());

        // 系統バランス覚醒
        cafe.put("minEquipmentRank", minRank);
        cafe.put("synergyMultiplierBasisPoints", synergy == null ? 10_000 : synergy.multiplierBasisPoints());
        cafe.put("nextSynergyRank", nextSynergy == null ? null : nextSynergy.minRank());
        cafe.put("nextSynergyMultiplierBasisPoints",
                nextSynergy == null ? null : nextSynergy.multiplierBasisPoints());
        cafe.put("nextSynergyMissingTracks", nextSynergyMissing);

        // アクティブ効果（ラッシュ・VIP・コンボ・復習ブースト・大当たり確率）
        boolean rushOwned = ownedItemWithEffect("rush_multiplier") != null;
        cafe.put("rushOwned", rushOwned);
        cafe.put("rushCharge", rushOwned ? cafeRushCharge : 0);
        cafe.put("rushTriggerTasks", RUSH_TRIGGER_TASKS);
        cafe.put("rushRemaining", rushOwned ? cafeRushRemaining : 0);
        cafe.put("rushMultiplierPercent", currentRushMultiplierPercent());
        boolean vipOwned = ownedItemWithEffect("vip_guest") != null;
        cafe.put("vipOwned", vipOwned);
        cafe.put("vipChancePerMille", vipOwned ? VIP_GUEST_CHANCE_PER_MILLE : 0);
        boolean comboOwned = ownedItemWithEffect("task_combo") != null;
        int comboNextIn = comboOwned
                ? (int) (TASK_COMBO_INTERVAL - (cafeTaskRewardCount % TASK_COMBO_INTERVAL))
                : 0;
        cafe.put("comboOwned", comboOwned);
        cafe.put("comboNextIn", comboNextIn);
        // 王冠を持つ人の、復習でのコンボとラッシュ。無ければ null
        Map<String, Object> reviewHits = null;
        if (ownedItemWithEffect("review_hits") != null) {
            reviewHits = new LinkedHashMap<>();
            reviewHits.put("comboNextIn", TASK_COMBO_INTERVAL - cafeReviewCombo);
            reviewHits.put("rushCharge", cafeReviewRushCharge);
            reviewHits.put("rushRemaining", cafeReviewRushRemaining);
        }
        cafe.put("reviewHits", reviewHits);
        cafe.put("reviewBoostReady",
                cafeReviewBoostReady && ownedItemWithEffect("review_next_boost") != null);
        cafe.put("luckyChancePercent", effectiveLuckyChancePercent());
        cafe.put("luckyChainPercent", luckyChainPercent());
        cafe.put("investmentMultiplier", cafeInvestmentMultiplier());
        cafe.put("luckyGrowthPercent", luckyGrowthPercent());
        cafe.put("storeGrowthMultiplier", storeGrowthMultiplier());

        cafe.put("quizStreakGoal", QUIZ_STREAK_ITEM_RUN);
        cafe.put("quizFirstStreak", cafeQuizFirstStreak);
        cafe.put("quizReviewRun", cafeQuizMasteryRun.size());
        cafe.put("reviewedTaskPercent", reviewedTaskPercent());
        cafe.put("equipmentDiscountPercent", equipmentDiscountPercent());
        cafe.put("storeCount", cafeStores);
        cafe.put("maxStores", MAX_CAFE_STORES);
        cafe.put("storeLimit", Math.max(cafeStores, progressStoreLimit));
        cafe.put("nextStoreUnlockStars", canExpandNetwork || maximumNetwork
                ? null : nextCafeStoreUnlockStars());
        int nextStoreGain = canExpandNetwork ? nextCafeStoreGain(progressStoreLimit) : 0;
        cafe.put("nextStoreGain", nextStoreGain);
        cafe.put("nextStoreCount", canExpandNetwork ? cafeStores + nextStoreGain : null);
        cafe.put("expansionCost", canExpandNetwork ? nextCafeExpansionCost() : null);
        cafe.put("investmentLevel", cafeInvestmentLevel);
        CafeInvestment nextInvestment = nextCafeInvestment();
        cafe.put("endgameInvestment", cafeInvestmentVisible() && nextInvestment != null
                ? cafeInvestmentToClientJson(nextInvestment)
                : null);
        cafe.put("ownedUpgrades", new ArrayList<>(cafeUpgrades));
        cafe.put("ownedAutomation", new ArrayList<>(cafeAutomationUpgrades));
        cafe.put("ownedItems", new ArrayList<>(cafeItems));

        List<Object> upgrades = new ArrayList<>();
        for (CafeUpgrade u : CafeCatalog.UPGRADES) {
            CafeUpgrade equipped = currentCafeUpgrade(u.effectType());
            int nextTier = equipped == null ? 1 : equipped.tier() + 1;
            double effectiveCost = cafeUpgradeCost(u);
            boolean available = u.tier() == nextTier;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", u.id());
            item.put("name", u.name());
            item.put("emoji", u.emoji());
            item.put("description", u.description());
            item.put("cost", effectiveCost);
            item.put("baseCost", u.cost());
            item.put("discounted", effectiveCost < u.cost());
            item.put("tier", u.tier());
            item.put("effectType", u.effectType());
            item.put("effectValue", u.effectValue());
            item.put("owned", cafeUpgrades.contains(u.id()));
            item.put("equipped", equipped != null && equipped.id().equals(u.id()));
            item.put("available", available);
            if (available) {
                double projected = projectOrderCashWithUpgrade(u, learning);
                if (projected > nextOrderCash) {
                    item.put("projectedNextOrderCash", projected);
                }
            }
            upgrades.add(item);
        }
        cafe.put("upgrades", upgrades);

        List<Object> automation = new ArrayList<>();
        int nextAutomationTier = activeAutomation == null ? 1 : activeAutomation.tier() + 1;
        for (CafeAutomation item : CafeCatalog.AUTOMATION) {
            double effectiveCost = cafeAutomationCost(item);
            Map<String, Object> value = new LinkedHashMap<>();
            value.put("id", item.id());
            value.put("name", item.name());
            value.put("emoji", item.emoji());
            value.put("description", item.description());
            value.put("cost", effectiveCost);
            value.put("baseCost", item.cost());
            value.put("discounted", effectiveCost < item.cost());
            value.put("tier", item.tier());
            value.put("rateBasisPointsPerMinute", item.rateBasisPointsPerMinute());
            value.put("owned", cafeAutomationUpgrades.contains(item.id()));
            value.put("equipped", activeAutomation != null && activeAutomation.id().equals(item.id()));
            value.put("available", item.tier() == nextAutomationTier);
            automation.add(value);
        }
        cafe.put("automation", automation);

        List<Object> decor = new ArrayList<>();
        for (CafeDecor each : CafeCatalog.DECOR) {
            Map<String, Object> value = new LinkedHashMap<>();
            boolean revealed = cafeDecorRevealed(each);
            value.put("id", each.id());
            value.put("revealed", revealed);
            value.put("afterAll", each.afterAll() && !allCleared());
            // まだ影だけの品は、名前も値段も渡さない
            if (revealed) {
                value.put("name", each.name());
                value.put("description", each.description());
                value.put("cost", each.cost());
            }
            value.put("slot", each.slot());
            value.put("slotName", CafeCatalog.DECOR_SLOTS.get(each.slot()).name());
            value.put("inside", CafeCatalog.DECOR_SLOTS.get(each.slot()).inside());
            value.put("owned", cafeDecor.contains(each.id()));
            value.put("placed", each.id().equals(cafePlacedDecor.get(each.slot())));
            decor.add(value);
        }
        cafe.put("decor", decor);

        // 店の絵に出す見た目。模様替えしていない所は、いちばん新しい物のランク
        Map<String, Object> looks = new LinkedHashMap<>();
        for (String slot : CafeCatalog.LOOK_SLOTS) {
            looks.put(slot, shownLook(slot));
        }
        cafe.put("looks", looks);
        // 前の店の見た目にしている間にランクが上がった。新しい店を見せて、どちらにするか選んでもらう
        cafe.put("shopLookAsk", shownLook(CafeCatalog.SHOP_LOOK) < level.level()
                && cafeShopLookRank < level.level());
        cafe.put("comfortPercent", cafeComfortPercent());
        cafe.put("comfortPercentPerDecor", CafeCatalog.COMFORT_PERCENT_PER_DECOR);

        List<Object> items = new ArrayList<>();
        List<Map<String, Object>> undiscovered = new ArrayList<>();
        int unseenItemCount = 0;
        for (CafeItem item : CafeCatalog.ITEMS) {
            boolean owned = cafeItems.contains(item.id());
            boolean discovered = owned || isCafeItemDiscovered(item);
            if (!discovered) {
                Map<String, Object> locked = new LinkedHashMap<>();
                locked.put("hint", itemUnlockHint(item));
                locked.put("partRelic", item.partRelic());
                undiscovered.add(locked);
                continue;
            }
            boolean unseen = !cafeSeenItems.contains(item.id());
            if (unseen) {
                unseenItemCount++;
            }
            Map<String, Object> value = new LinkedHashMap<>();
            value.put("id", item.id());
            value.put("name", item.name());
            value.put("emoji", item.emoji());
            value.put("description", item.description()
                    + (owned && item.hasEffect("lucky_growth") ? "　いま+" + timesText(luckyGrowthPercent()) + "%" : "")
                    + (owned && item.hasEffect("store_growth") ? "　いま×" + String.format(java.util.Locale.ROOT, "%.2f", storeGrowthMultiplier()) : ""));
            value.put("cost", item.cost());
            value.put("discovered", true);
            value.put("unseen", unseen);
            value.put("owned", owned);
            value.put("partRelic", item.partRelic());
            List<Object> effects = new ArrayList<>();
            for (CafeItemEffect effect : item.effects()) {
                Map<String, Object> e = new LinkedHashMap<>();
                e.put("type", effect.type());
                e.put("value", effect.value());
                effects.add(e);
            }
            value.put("effects", effects);
            value.put("unlockNote", item.byAchievement()
                    ? CafeCatalog.ACHIEVEMENT_NOTES.getOrDefault(item.unlockAchievement(), "")
                    : "");
            items.add(value);
        }
        cafe.put("items", items);
        // 残りを全部は渡さない。何種類あるかも、先のヒントも、見つけるまでの楽しみにする
        cafe.put("lockedItems", undiscovered.subList(
                0, Math.min(undiscovered.size(), itemHintCount(items.size()))));
        cafe.put("totalItemCount", CafeCatalog.ITEMS.size());
        cafe.put("unseenItemCount", unseenItemCount);
        return cafe;
    }

    /** 一度に見せる入手ヒントの数。はじめは少しだけにして、アイテムを見つけるほど増やす。 */
    private static int itemHintCount(int discovered) {
        return Math.min(ITEM_HINTS_MAX, ITEM_HINTS_START + discovered / ITEM_HINTS_STEP);
    }

    private String itemUnlockHint(CafeItem item) {
        if (item.unlockAchievement().equals("all_part_relics")) {
            return CafeCatalog.ACHIEVEMENT_NOTES.get("all_part_relics")
                    + "（いま " + ownedPartRelics() + " / " + CafeCatalog.PART_RELICS + "）";
        }
        if (item.byAchievement()) {
            return CafeCatalog.ACHIEVEMENT_NOTES.getOrDefault(item.unlockAchievement(), "学習を進めると解放");
        }
        return "★" + item.unlockStars() + " 到達 ＆ 累計売上を達成すると解放";
    }

    /**
     * 指定設備を1段購入した場合の1問売上プレビュー（系統覚醒の切り上がりも反映）。
     */
    private double projectOrderCashWithUpgrade(CafeUpgrade candidate, CafeLearningProgress learning) {
        boolean wasOwned = cafeUpgrades.contains(candidate.id());
        if (!wasOwned) {
            cafeUpgrades.add(candidate.id());
        }
        try {
            return cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning);
        } finally {
            if (!wasOwned) {
                cafeUpgrades.remove(candidate.id());
            }
        }
    }

    CafeAward rewardTask(CafeLearningProgress learning, String taskKey) {
        syncPartAchievements(learning);
        refreshCafeAchievements();
        cafePassiveCashSinceTask = 0;
        cafeReviewPassiveCredits = 0;
        resetCafePassiveClock();
        settleMissingQuizTips(learning);
        cafeQuizTips.put(lessonIdOf(taskKey), quizTipWorth(learning));
        long cups = cupsPerNetworkOrderWithUpgrades();
        double cash = cafeCashForCups(cups, learning);
        if (thanksCash(cafeCash) > 0) {
            // 感謝の手紙は同じ問題から1日1回。解いたその日の復習で、もう一度届かないようにする
            rollReviewPayDay();
            cafeReviewPaidTasks.add(taskKey);
        }
        return afterAnswer(
                addCafeReward("task", cash, cups, taskKey, false, taskKey.equals(cafeJustOvercame), false),
                taskKey, true);
    }

    CafeAward rewardReview(CafeLearningProgress learning, String taskKey, boolean cleanRecall) {
        syncPartAchievements(learning);
        rollReviewPayDay();
        boolean firstToday = cafeReviewPaidTasks.add(taskKey);
        return afterAnswer(payReview(learning, REVIEW_REWARD_PERCENT, cleanRecall, taskKey, firstToday),
                taskKey, firstToday);
    }

    CafeAward rewardEarlyReview(
            CafeLearningProgress learning, String taskKey, boolean cleanRecall) {
        syncPartAchievements(learning);
        rollReviewPayDay();
        if (cafeReviewPaidTasks.contains(taskKey)) {
            return afterAnswer(CafeAward.NONE, taskKey, false);
        }
        if (cafeReviewEarlyPaid >= REVIEW_EARLY_REWARD_TASKS_PER_DAY) {
            // 早めの復習の枠は使い切っても、感謝の手紙のコインは届く。コンボや大当たりも、枠の中と同じように当たる
            boolean thanks = thanksCash(cafeCash) > 0 && cafeReviewPaidTasks.add(taskKey);
            return afterAnswer(thanks ? payReview(learning, 0, cleanRecall, taskKey, true) : CafeAward.NONE,
                    taskKey, thanks);
        }
        cafeReviewEarlyPaid++;
        cafeReviewPaidTasks.add(taskKey);
        return afterAnswer(payReview(learning, REVIEW_EARLY_REWARD_PERCENT, cleanRecall, taskKey, true),
                taskKey, true);
    }

    // ------------------------------------------------- 全問制覇のあと

    /** 公開中の問題を、一度でも全部解いたか。 */
    private boolean allCleared() {
        return cafeAchievements.contains(CafeCatalog.ALL_CLEARED);
    }

    private CafeCatalog.CafeLevel currentShop() {
        return CafeCatalog.shopFor(learningRecord.clearedTaskCount(), cafeFrontierOpened);
    }

    /** これから建てる（建てている）店。もう無ければ null。 */
    private CafeCatalog.FrontierShop nextFrontier() {
        return cafeFrontierOpened < CafeCatalog.FRONTIER.size()
                ? CafeCatalog.FRONTIER.get(cafeFrontierOpened) : null;
    }

    /** 残高が {@code cash} のとき、感謝の手紙が正解1問で届ける額（王冠の×2と飾りの上乗せまで。当たりの倍率を掛ける前）。まだ無ければ0。 */
    private double thanksCash(double cash) {
        CafeItem letter = ownedItemWithEffect("thanks_percent");
        return letter == null ? 0 : Math.floor(applyPercent(Math.max(THANKS_MIN_CASH,
                Math.min(THANKS_MAX_CASH, cash * letter.effectValue("thanks_percent") / 100)),
                100L + cafeComfortPercent()) * relicMultiplier("crown_percent"));
    }

    /**
     * 感謝の手紙のコインだけで {@code goal} に届くまでの、復習の正解の数。王冠があれば、必ず当たるコンボとラッシュも数える。
     * 大当たりやVIP客は数えないので、実際はもっと早い。
     */
    private int thanksAnswersTo(double goal) {
        boolean hits = ownedItemWithEffect("review_hits") != null;
        CafeItem comboBook = hits ? ownedItemWithEffect("task_combo") : null;
        boolean rushBell = hits && ownedItemWithEffect("rush_multiplier") != null;
        CafeItem synergy = ownedItemWithEffect("combo_synergy");
        int charge = cafeReviewRushCharge;
        int remaining = cafeReviewRushRemaining;
        int answers = 0;
        for (double cash = cafeCash; cash < goal && thanksCash(cash) > 0; ) {
            answers++;
            double times = 1;
            boolean combo = comboBook != null && (cafeReviewCombo + answers) % TASK_COMBO_INTERVAL == 0;
            boolean rush = rushBell && remaining > 0;
            if (combo) {
                times *= comboBook.effectValue("task_combo");
            }
            if (rush) {
                times *= currentRushMultiplierPercent() / 100.0;
                remaining--;
            } else if (rushBell && ++charge >= RUSH_TRIGGER_TASKS) {
                charge = 0;
                remaining = RUSH_DURATION_TASKS;
            }
            if (combo && rush && synergy != null) {
                times *= synergy.effectValue("combo_synergy");
            }
            cash += thanksCash(cash) * times;
        }
        return answers;
    }

    /**
     * 問題に正解したあとの、全問制覇のお楽しみ。感謝の手紙のコインを足し、次の店の工事を進める。
     *
     * <p>手紙のコインは、初めて解いた問題にも復習にも付ける。復習だけに付けると、新しい問題が増えたときに、
     * 解くより復習を回すほうが得になってしまう。この回に当たったコンボや大当たりの倍率も掛ける。掛けないと、
     * 手紙の額に埋もれて、当たってもうれしくなくなる。</p>
     *
     * @param firstToday きょうこの問題で受け取るのが初めてか
     */
    private CafeAward afterAnswer(CafeAward award, String taskKey, boolean firstToday) {
        List<String> events = new ArrayList<>(award.itemEvents());
        List<ProgressStore.RewardStep> steps = new ArrayList<>(award.steps());
        double cash = award.cash();
        double startCash = award.startCash();
        double hit = 1;
        for (ProgressStore.RewardStep step : steps) {
            hit *= step.times() > 0 ? step.times() : 1;
        }
        double thanks = firstToday ? Math.floor(thanksCash(cafeCash) * hit) : 0;
        if (thanks > 0) {
            CafeItem letter = ownedItemWithEffect("thanks_percent");
            cash = coins(cash + thanks);
            events.add(letter.emoji() + " " + letter.name() + "のお祝いコイン"
                    + (hit > 1 ? "も×" + formatPercentAsMultiplier((int) Math.min(Integer.MAX_VALUE, Math.round(hit * 100))) : ""));
            String event = events.get(events.size() - 1);
            if (award.cash() > 0) {
                steps.add(new ProgressStore.RewardStep(letter.name(), 0, cash, event));
            } else {
                // 売上が無い回は、手紙のコインに倍率の札を付けて見せる
                List<Boost> boosts = steps.stream()
                        .map(step -> new Boost(step.name(), step.times(), step.event())).toList();
                startCash = startCash(cash, boosts);
                steps = new ArrayList<>(rewardSteps(cash, boosts));
            }
            earn(thanks, events);
            saver.soon();
        }
        CafeCatalog.FrontierShop site = cafeFrontierBuilding ? nextFrontier() : null;
        if (site != null && cafeFrontierTasks.add(taskKey)) {
            events.add("🏗️ 次の店の工事 " + cafeFrontierTasks.size() + " / " + site.tasks() + "問");
            if (cafeFrontierTasks.size() >= site.tasks()) {
                cafeFrontierOpened++;
                cafeFrontierBuilding = false;
                cafeFrontierTasks.clear();
            }
            saver.soon();
        }
        return new CafeAward(cash, award.cups(), award.baseCash(), List.copyOf(events),
                startCash, List.copyOf(steps));
    }

    FrontierResult startFrontier() {
        CafeCatalog.FrontierShop next = nextFrontier();
        if (next == null) {
            return new FrontierResult(false, "次に建てられる店はまだありません", 0, "");
        }
        if (!allCleared()) {
            return new FrontierResult(false, "公開中の問題をすべてクリアすると着工できます", 0, "");
        }
        if (cafeFrontierBuilding) {
            return new FrontierResult(false, "もう工事が始まっています", 0, "");
        }
        if (cafeCash < next.cost()) {
            return new FrontierResult(false, "コインが足りません", 0, "");
        }
        cafeCash -= next.cost();
        cafeFrontierBuilding = true;
        cafeFrontierTasks.clear();
        saver.soon();
        return new FrontierResult(true, null, next.shop().level(), next.shop().title());
    }

    /** 次の店の様子。★で開く店がまだ残っているときと、もう次が無いときは null。 */
    private Map<String, Object> frontierToClientJson() {
        CafeCatalog.FrontierShop next = nextFrontier();
        if (next == null || currentShop().level() != next.shop().level() - 1) {
            return null;
        }
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("level", next.shop().level());
        value.put("title", next.shop().title());
        value.put("cost", next.cost());
        value.put("tasks", next.tasks());
        value.put("answers", cafeFrontierBuilding ? 0 : thanksAnswersTo(next.cost()));
        value.put("building", cafeFrontierBuilding);
        value.put("done", cafeFrontierBuilding ? cafeFrontierTasks.size() : 0);
        // 工事中の絵の番号（1から）。問題数を絵の枚数で等分する
        value.put("site", cafeFrontierBuilding
                ? 1 + cafeFrontierTasks.size() * next.site() / next.tasks() : 0);
        return value;
    }

    private void rollReviewPayDay() {
        String today = LearningDay.todayText();
        if (!today.equals(cafeReviewPaidDay)) {
            cafeReviewPaidDay = today;
            cafeReviewPaidTasks.clear();
            cafeReviewEarlyPaid = 0;
        }
    }

    private CafeAward payReview(
            CafeLearningProgress learning, int percent, boolean cleanRecall, String taskKey,
            boolean firstToday) {
        double taskCash = cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning);
        double base = applyPercent(taskCash, percent);
        double cash = applyPercent(base, 100L + cafeReviewBonusPercent());
        double cap = applyPercent(taskCash, REVIEW_REWARD_MAX_PERCENT);
        return addCafeReward("review", Math.min(cash, cap), 0, null, cleanRecall,
                taskKey.equals(cafeJustOvercame), firstToday && ownedItemWithEffect("review_hits") != null);
    }

    private int reviewEarlyRewardLeft() {
        if (!LearningDay.todayText().equals(cafeReviewPaidDay)) {
            return REVIEW_EARLY_REWARD_TASKS_PER_DAY;
        }
        return Math.max(0, REVIEW_EARLY_REWARD_TASKS_PER_DAY - cafeReviewEarlyPaid);
    }

    Set<String> rewardedChapterIds() {
        return Set.copyOf(rewardedChapters);
    }

    CafeAward rewardChapter(
            String chapterId, CafeLearningProgress learning, int chapterTaskCount) {
        if (!rewardedChapters.add(chapterId)) {
            return CafeAward.NONE;
        }
        syncPartAchievements(learning);
        // 満席ラッシュベル所持時は、章制覇でも即座に満席ラッシュへ突入する
        boolean rushTriggeredByChapter = false;
        if (ownedItemWithEffect("rush_multiplier") != null) {
            cafeRushRemaining = RUSH_DURATION_TASKS;
            cafeRushCharge = 0;
            rushTriggeredByChapter = true;
        }
        long chapterOrderCups = saturatedMultiply(
                cupsPerNetworkOrderWithUpgrades(), Math.max(1, chapterTaskCount));
        long baseBatches = ceilDivide(chapterOrderCups / CUPS_PER_BATCH, 4L);
        long cups = saturatedMultiply(
                applyPercent(baseBatches, 100L + cafeChapterBonusPercent()), CUPS_PER_BATCH);
        double cash = cafeCashForCups(cups, learning);
        CafeAward award = addCafeReward("chapter", cash, cups);
        if (rushTriggeredByChapter) {
            List<String> events = new ArrayList<>(award.itemEvents());
            events.add("🔥 章制覇で満席ラッシュ突入！次の" + RUSH_DURATION_TASKS
                    + "問が×" + formatPercentAsMultiplier(currentRushMultiplierPercent()));
            return new CafeAward(award.cash(), award.cups(), award.baseCash(), List.copyOf(events),
                    award.startCash(), award.steps());
        }
        return award;
    }

    private CafeAward rewardQuiz(String key, CafeLearningProgress learning) {
        if (!rewardedQuizzes.add(key)) {
            return CafeAward.NONE;
        }
        double cash = quizTipCash(learning);
        Double settled = cafeQuizTips.get(lessonIdOf(key));
        double worth = quizTipWorth(learning);
        if (settled != null && settled < worth) {
            cash = Math.max(1.0, Math.floor(cash * (settled / worth)));
        }
        return addCafeReward("quiz", cash, 0);
    }

    /** クイズ1問のチップ。アイテムの倍率を掛ける前の額。 */
    private double quizTipCash(CafeLearningProgress learning) {
        double taskCash = cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning);
        double baseTip = Math.max(100.0 * cafeStores, applyPercent(taskCash, 2L));
        return applyPercent(baseTip, 100L + cafeQuizTipPercent());
    }

    /** いまクイズに答えたらもらえる額。運で増えるぶん（大当たり・VIP客）は除く。 */
    private double quizTipWorth(CafeLearningProgress learning) {
        CafeItem megaphone = ownedItemWithEffect("quiz_multiplier");
        double tip = quizTipCash(learning) * (megaphone == null ? 1 : megaphone.effectValue("quiz_multiplier"));
        return coins(Math.floor(tip * alwaysOnMultiplier()));
    }

    /** 版46までの記録には、レッスンを終えた時点のチップが無い。いまの額で決めて、ここから先は増やさない。 */
    private boolean settleMissingQuizTips(CafeLearningProgress learning) {
        if (!cafeQuizTipsMissing || learning == null) {
            return false;
        }
        cafeQuizTipsMissing = false;
        double worth = quizTipWorth(learning);
        for (String key : learningRecord.clearedKeys()) {
            cafeQuizTips.putIfAbsent(lessonIdOf(key), worth);
        }
        return true;
    }

    /** 問題・クイズのキー（{@code レッスンID#番号}）が属するレッスン。 */
    private static String lessonIdOf(String key) {
        int at = key.indexOf('#');
        return at < 0 ? key : key.substring(0, at);
    }

    PurchaseResult purchaseCafeUpgrade(String id) {
        CafeUpgrade upgrade = CafeCatalog.UPGRADES.stream()
                .filter(u -> u.id().equals(id))
                .findFirst()
                .orElse(null);
        if (upgrade == null) {
            return new PurchaseResult(false, "その設備はありません", null, null);
        }
        if (cafeUpgrades.contains(id)) {
            return new PurchaseResult(false, "その設備は購入済みです", upgrade, null);
        }
        CafeUpgrade equipped = currentCafeUpgrade(upgrade.effectType());
        if (equipped != null && upgrade.tier() < equipped.tier()) {
            return new PurchaseResult(false,
                    "すでに上位設備「" + equipped.name() + "」を装備しています", upgrade, equipped);
        }
        int nextTier = equipped == null ? 1 : equipped.tier() + 1;
        if (upgrade.tier() != nextTier) {
            CafeUpgrade next = CafeCatalog.upgradeAt(upgrade.effectType(), nextTier);
            String nextName = next == null ? "現在の設備" : "「" + next.name() + "」";
            return new PurchaseResult(false,
                    "先に" + nextName + "へアップグレードしてください", upgrade, equipped);
        }
        double cost = cafeUpgradeCost(upgrade);
        if (cafeCash < cost) {
            return new PurchaseResult(false, "コインが足りません", upgrade, equipped);
        }
        cafeCash -= cost;
        cafeUpgrades.add(id);
        cafeLooks.remove(upgrade.effectType());   // 買った物は、そのまま店に置く
        resetCafePassiveClock();
        saver.soon();
        return new PurchaseResult(true, null, upgrade, equipped);
    }

    AutomationPurchaseResult purchaseCafeAutomation(String id) {
        CafeAutomation automation = CafeCatalog.AUTOMATION.stream()
                .filter(item -> item.id().equals(id))
                .findFirst()
                .orElse(null);
        if (automation == null) {
            return new AutomationPurchaseResult(false, "その自動営業設備はありません", null, null);
        }
        if (cafeAutomationUpgrades.contains(id)) {
            return new AutomationPurchaseResult(false, "その自動営業設備は購入済みです",
                    automation, null);
        }
        CafeAutomation equipped = currentCafeAutomation();
        int nextTier = equipped == null ? 1 : equipped.tier() + 1;
        if (automation.tier() != nextTier) {
            CafeAutomation next = CafeCatalog.automationAt(nextTier);
            String nextName = next == null ? "現在の設備" : "「" + next.name() + "」";
            return new AutomationPurchaseResult(false,
                    "先に" + nextName + "へアップグレードしてください", automation, equipped);
        }
        double cost = cafeAutomationCost(automation);
        if (cafeCash < cost) {
            return new AutomationPurchaseResult(false, "コインが足りません", automation, equipped);
        }
        cafeCash -= cost;
        cafeAutomationUpgrades.add(id);
        cafeLooks.remove(CafeCatalog.AUTO_LOOK);
        resetCafePassiveClock();
        saver.soon();
        return new AutomationPurchaseResult(true, null, automation, equipped);
    }

    PassiveSalesResult startCafePassiveSales(
            String sessionId, CafeLearningProgress learning) {
        cafePassiveSessionId = sessionId;
        cafePassiveLastTickNanos = System.nanoTime();
        cafePassiveRemainder = 0;
        return new PassiveSalesResult(0, cafePassiveCashPerMinute(learning), true);
    }

    /**
     * 前の連絡からの売上を精算する。
     *
     * @param away カフェ以外の画面を見ていたか。お客さんの会計も時間で数え、あとで知らせるぶんへ足す。
     *             カフェを見ている間の会計は、絵に合わせて {@link #serveCafeGuest} が受ける
     */
    PassiveSalesResult collectCafePassiveSales(
            String sessionId, CafeLearningProgress learning, boolean away) {
        if (sessionId == null || !sessionId.equals(cafePassiveSessionId)) {
            return new PassiveSalesResult(0, cafePassiveCashPerMinute(learning), false);
        }
        long now = System.nanoTime();
        long elapsedMillis = Math.max(0L, (now - cafePassiveLastTickNanos) / 1_000_000L);
        elapsedMillis = Math.min(elapsedMillis, MAX_PASSIVE_TICK_MILLIS);
        cafePassiveLastTickNanos = now;

        double ratePerMinute = cafePassiveCashPerMinute(learning);
        consumeReviewPassiveCredits(learning);
        double numerator = cafePassiveRemainder + ratePerMinute * elapsedMillis;
        double sold = Math.floor(numerator / 60_000.0);
        cafePassiveRemainder = Math.max(0.0, numerator - sold * 60_000.0);
        double earned = takePassiveCash(sold, learning);
        if (away) {
            cafeAwayAutoCash = coins(cafeAwayAutoCash + earned);
            cafeAwayMillis += elapsedMillis;
            if (cafeAwayMillis >= AWAY_GUEST_INTERVAL_MILLIS) {
                cafeAwayMillis -= AWAY_GUEST_INTERVAL_MILLIS;
                double paid = sellToGuests(cafeStores, learning);
                if (paid > 0) {
                    cafeAwayGuests = saturatedAdd(cafeAwayGuests, cafeStores);
                    cafeAwayGuestCash = coins(cafeAwayGuestCash + paid);
                    earned += paid;
                }
            }
        }
        return new PassiveSalesResult(earned, ratePerMinute, true);
    }

    PassiveSalesResult stopCafePassiveSales(
            String sessionId, CafeLearningProgress learning, boolean away) {
        PassiveSalesResult result = collectCafePassiveSales(sessionId, learning, away);
        if (sessionId != null && sessionId.equals(cafePassiveSessionId)) {
            cafePassiveSessionId = null;
            cafePassiveLastTickNanos = 0;
            cafePassiveRemainder = 0;
        }
        return new PassiveSalesResult(result.cash(), result.cashPerMinute(), false);
    }

    /** カフェ画面の絵の中で、お客さんが1人コーヒーを買った。 */
    PassiveSalesResult serveCafeGuest(String sessionId, CafeLearningProgress learning) {
        double ratePerMinute = cafePassiveCashPerMinute(learning);
        if (sessionId == null || !sessionId.equals(cafePassiveSessionId)) {
            return new PassiveSalesResult(0, ratePerMinute, false);
        }
        long now = System.nanoTime();
        if (cafeGuestServed && now - cafeLastGuestNanos < MIN_GUEST_INTERVAL_NANOS) {
            return new PassiveSalesResult(0, ratePerMinute, true);
        }
        cafeGuestServed = true;
        cafeLastGuestNanos = now;
        consumeReviewPassiveCredits(learning);
        return new PassiveSalesResult(sellToGuests(1L, learning), ratePerMinute, true);
    }

    /**
     * カフェへ入ったときに、離れていた間の売上を知らせて数え直す。
     * まだ1人も来ていなければ、知らせるほどのことが無いので次の機会まで取っておく。
     */
    AwaySales receiveAwaySales(String sessionId, CafeLearningProgress learning) {
        collectCafePassiveSales(sessionId, learning, true);
        if (cafeAwayGuests <= 0) {
            return new AwaySales(0, 0, 0);
        }
        AwaySales sales = new AwaySales(cafeAwayGuests, cafeAwayGuestCash, cafeAwayAutoCash);
        clearAwaySales();
        saver.soon();
        return sales;
    }

    private void clearAwaySales() {
        cafeAwayAutoCash = 0;
        cafeAwayGuestCash = 0;
        cafeAwayGuests = 0;
    }

    /** お客さんへ1人1杯ずつ売る。1杯の値段は、問題の報酬を杯数で割ったものと同じ。 */
    private double sellToGuests(long guests, CafeLearningProgress learning) {
        double paid = takePassiveCash(guests * cafeCashPerCup(learning), learning);
        if (paid > 0) {
            cafeCups = saturatedAdd(cafeCups, guests);
        }
        return paid;
    }

    private double cafeCashPerCup(CafeLearningProgress learning) {
        long cups = cupsPerNetworkOrderWithUpgrades();
        return Math.max(1.0, Math.floor(cafeCashForCups(cups, learning) / cups));
    }

    /** 学習以外の売上を、次の★までの枠に収まるぶんだけ受け取る。受け取った額を返す。 */
    private double takePassiveCash(double amount, CafeLearningProgress learning) {
        double remaining = Math.max(0.0, cafePassiveCashCap(learning) - cafePassiveCashSinceTask);
        double earned = Math.min(remaining, amount);
        if (earned <= 0) {
            return 0.0;
        }
        cafeCash = coins(cafeCash + earned);
        cafeLifetimeCash = coins(cafeLifetimeCash + earned);
        cafePassiveCashSinceTask = coins(cafePassiveCashSinceTask + earned);
        saver.eventually();
        return earned;
    }

    private void consumeReviewPassiveCredits(CafeLearningProgress learning) {
        if (cafeReviewPassiveCredits <= 0) {
            return;
        }
        double refund = usualTaskCash(learning) * cafeReviewPassiveCredits;
        cafeReviewPassiveCredits = 0;
        cafePassiveCashSinceTask = Math.max(0.0, cafePassiveCashSinceTask - refund);
        saver.eventually();
    }

    ItemPurchaseResult purchaseCafeItem(String id) {
        CafeItem item = CafeCatalog.ITEMS.stream()
                .filter(candidate -> candidate.id().equals(id))
                .findFirst()
                .orElse(null);
        if (item == null) {
            return new ItemPurchaseResult(false, "そのアイテムはありません", null);
        }
        if (cafeItems.contains(id)) {
            return new ItemPurchaseResult(false, "そのアイテムは所持済みです", item);
        }
        if (!isCafeItemDiscovered(item)) {
            return new ItemPurchaseResult(false, "このアイテムはまだ発見されていません", item);
        }
        if (cafeCash < item.cost()) {
            return new ItemPurchaseResult(false, "コインが足りません", item);
        }
        cafeCash -= item.cost();
        cafeItems.add(id);
        refreshCafeAchievements();
        resetCafePassiveClock();
        saver.soon();
        return new ItemPurchaseResult(true, null, item);
    }

    /**
     * 飾りの正体が見えているか。場所ごとに安い順で、1つ買うと次の1つが見える。
     * 全部を最初から並べると、次は何だろうという楽しみが無くなるため。
     */
    private boolean cafeDecorRevealed(CafeDecor decor) {
        if (cafeDecor.contains(decor.id())) {
            return true;
        }
        if (decor.afterAll() && !allCleared()) {
            return false;
        }
        CafeDecor before = null;
        for (CafeDecor each : CafeCatalog.DECOR) {
            if (each.id().equals(decor.id())) {
                break;
            }
            if (each.slot().equals(decor.slot())) {
                before = each;
            }
        }
        return before == null || cafeDecor.contains(before.id());
    }

    /** 飾りを買って、その場所へ置く。前に置いてあった物は手元に残り、いつでも戻せる。 */
    DecorResult purchaseCafeDecor(String id) {
        CafeDecor decor = CafeCatalog.decorOf(id);
        if (decor == null) {
            return new DecorResult(false, "その飾りはありません", null);
        }
        if (cafeDecor.contains(id)) {
            return new DecorResult(false, "その飾りは購入済みです", decor);
        }
        if (!cafeDecorRevealed(decor)) {
            return new DecorResult(false, decor.afterAll() && !allCleared()
                    ? "公開中の問題をすべてクリアすると選べます"
                    : "同じ場所の1つ前の飾りを買うと選べます", null);
        }
        if (cafeCash < decor.cost()) {
            return new DecorResult(false, "コインが足りません", decor);
        }
        cafeCash -= decor.cost();
        cafeDecor.add(id);
        cafePlacedDecor.put(decor.slot(), id);
        resetCafePassiveClock();
        saver.soon();
        return new DecorResult(true, null, decor);
    }

    /** 持っている飾りを場所へ置く。id が空なら、その場所の物をしまう。 */
    DecorResult placeCafeDecor(String slot, String id) {
        if (!CafeCatalog.DECOR_SLOTS.containsKey(slot)) {
            return new DecorResult(false, "その場所はありません", null);
        }
        if (id.isEmpty()) {
            cafePlacedDecor.remove(slot);
            saver.soon();
            return new DecorResult(true, null, null);
        }
        CafeDecor decor = CafeCatalog.decorOf(id);
        if (decor == null || !decor.slot().equals(slot)) {
            return new DecorResult(false, "その場所に置ける飾りではありません", null);
        }
        if (!cafeDecor.contains(id)) {
            return new DecorResult(false, "その飾りはまだ持っていません", decor);
        }
        cafePlacedDecor.put(slot, id);
        saver.soon();
        return new DecorResult(true, null, decor);
    }

    /** その場所で選べる、いちばん新しい見た目（店のランクか設備のLv.）。設備がまだ無ければ0。 */
    private int newestLook(String slot) {
        if (slot.equals(CafeCatalog.SHOP_LOOK)) {
            return currentShop().level();
        }
        if (slot.equals(CafeCatalog.AUTO_LOOK)) {
            CafeAutomation automation = currentCafeAutomation();
            return automation == null ? 0 : automation.tier();
        }
        CafeUpgrade upgrade = currentCafeUpgrade(slot);
        return upgrade == null ? 0 : upgrade.tier();
    }

    /** いま店の絵に出す見た目。 */
    private int shownLook(String slot) {
        return Math.min(newestLook(slot), cafeLooks.getOrDefault(slot, Integer.MAX_VALUE));
    }

    /**
     * 店の建物か設備の見た目を選ぶ。変わるのは絵だけで、効果はいつも一番上のランクのまま。
     * いちばん新しい店（または0）を選んでいれば、次の店が開いたときに自動で替わる。
     *
     * @return 選べない理由。選べたら null
     */
    String chooseCafeLook(String slot, int tier) {
        if (!CafeCatalog.LOOK_SLOTS.contains(slot)) {
            return "その場所はありません";
        }
        int newest = newestLook(slot);
        if (tier < 0 || tier > newest) {
            return slot.equals(CafeCatalog.SHOP_LOOK)
                    ? "その店はまだ開店していません" : "その設備はまだ持っていません";
        }
        if (tier == 0 || tier == newest) {
            cafeLooks.remove(slot);
        } else {
            cafeLooks.put(slot, tier);
        }
        if (slot.equals(CafeCatalog.SHOP_LOOK)) {
            cafeShopLookRank = newest;
        }
        saver.soon();
        return null;
    }

    void markCafeItemsSeen() {
        boolean changed = false;
        for (CafeItem item : CafeCatalog.ITEMS) {
            if ((cafeItems.contains(item.id()) || isCafeItemDiscovered(item))
                    && cafeSeenItems.add(item.id())) {
                changed = true;
            }
        }
        if (changed) {
            saver.soon();
        }
    }

    ExpansionResult expandCafeNetwork() {
        if (cafeStores >= MAX_CAFE_STORES) {
            return new ExpansionResult(false, "店舗ネットワークは最大規模です",
                    cafeStores, 0, cafeStores, 0);
        }
        int storeLimit = currentCafeStoreLimit();
        if (cafeStores >= storeLimit) {
            Integer unlockStars = nextCafeStoreUnlockStars();
            String message = unlockStars == null
                    ? "店舗ネットワークは現在の上限です"
                    : "次の出店枠には★" + unlockStars + "が必要です";
            return new ExpansionResult(false, message, cafeStores, 0, cafeStores, 0);
        }
        double cost = nextCafeExpansionCost();
        if (cafeCash < cost) {
            return new ExpansionResult(false, "出店に必要なコインが足りません",
                    cafeStores, 0, cafeStores, cost);
        }
        int previousStores = cafeStores;
        int addedStores = nextCafeStoreGain(storeLimit);
        cafeCash -= cost;
        cafeStores += addedStores;
        refreshCafeAchievements();
        resetCafePassiveClock();
        saver.soon();
        return new ExpansionResult(true, null, previousStores, addedStores, cafeStores, cost);
    }

    InvestmentPurchaseResult purchaseCafeInvestment() {
        CafeInvestment investment = nextCafeInvestment();
        if (investment == null) {
            return new InvestmentPurchaseResult(false, "いまの教材で進められる大型プロジェクトは、すべて完了しています", null);
        }
        if (learningRecord.clearedTaskCount() < investment.requiredStars()) {
            return new InvestmentPurchaseResult(false,
                    "次のプロジェクトには★" + investment.requiredStars() + "が必要です",
                    investment);
        }
        if (cafeCash < investment.cost()) {
            return new InvestmentPurchaseResult(false,
                    "プロジェクトに必要なコインが足りません", investment);
        }
        cafeCash -= investment.cost();
        cafeInvestmentLevel = investment.level();
        resetCafePassiveClock();
        saver.soon();
        return new InvestmentPurchaseResult(true, null, investment);
    }

    private CafeAward addCafeReward(String trigger, double cash, long cups) {
        return addCafeReward(trigger, cash, cups, null, false, false, false);
    }

    /** @param reviewHits 王冠の力で、この復習でもコンボとラッシュを動かすか */
    private CafeAward addCafeReward(String trigger, double cash, long cups, String taskKey,
                                    boolean cleanRecall, boolean justOvercame, boolean reviewHits) {
        cafeRewardSequence = saturatedAdd(cafeRewardSequence, 1L);
        if (trigger.equals("task")) {
            cafeTaskRewardCount = saturatedAdd(cafeTaskRewardCount, 1L);
        }
        double baseCash = cash;
        double rewardedCash = cash;
        List<String> itemEvents = new ArrayList<>();
        // 画面が倍率を1つずつ見せるための内訳。掛け算は順番を変えても同じなので、盛り上がる順に並べる。
        // 大当たりは後ろへ回し、同時発動はいちばん最後に見せる
        List<Boost> boosts = new ArrayList<>();
        List<Boost> luckyBoosts = new ArrayList<>();
        Boost synergyBoost = null;
        int synergyTriggerCount = 0;

        // 1. ラッキーコイン（＋並列スレッド抽出炉の確率上昇＋黄金のラッキーコイン超大当たり昇格）
        CafeItem luckyCoin = ownedItemWithEffect("lucky_double");
        int luckyChance = effectiveLuckyChancePercent();
        if (luckyCoin != null && isLuckyHit(cafeRewardSequence, luckyChance)) {
            synergyTriggerCount++;
            CafeItem goldenLucky = ownedItemWithEffect("super_lucky");
            int chain = goldenLucky == null ? 0 : luckyChain(cafeRewardSequence);
            double times = luckyCoin.effectValue("lucky_double")
                    * (chain == 0 ? 1.0 : Math.pow(goldenLucky.effectValue("super_lucky"), chain));
            rewardedCash *= times;
            itemEvents.add(chain == 0
                    ? luckyCoin.emoji() + " " + luckyCoin.name() + "大当たり！ 獲得コイン×" + timesText(times)
                    : goldenLucky.emoji() + " " + goldenLucky.name() + " 大当たりが" + chain
                            + "連鎖！！ 獲得コイン×" + timesText(times));
            String event = itemEvents.get(itemEvents.size() - 1);
            luckyBoosts.add(new Boost("大当たり", luckyCoin.effectValue("lucky_double"), event));
            for (int i = 1; i <= chain; i++) {
                luckyBoosts.add(new Boost(i + "連鎖", goldenLucky.effectValue("super_lucky"), event));
            }
            CafeItem pigeon = ownedItemWithEffect("lucky_growth");
            if (pigeon != null) {        // この回の報酬から効く（いつも掛かる倍率は最後に掛ける）
                cafeLuckyGrowth = saturatedAdd(cafeLuckyGrowth, 1L + chain);
                itemEvents.add(pigeon.emoji() + " " + pigeon.name() + "がうわさを広めた！ 全報酬+"
                        + timesText(luckyGrowthPercent()) + "%に");
            }
        }

        // 2. コンボスタンプ帳（5問ごと×5）
        CafeItem comboBook = ownedItemWithEffect("task_combo");
        if (reviewHits) {
            cafeReviewCombo = (cafeReviewCombo + 1) % TASK_COMBO_INTERVAL;
        }
        if (comboBook != null && (trigger.equals("task") && cafeTaskRewardCount % TASK_COMBO_INTERVAL == 0
                || reviewHits && cafeReviewCombo == 0)) {
            int times = comboBook.effectValue("task_combo");
            rewardedCash *= times;
            synergyTriggerCount++;
            itemEvents.add(comboBook.emoji() + " " + comboBook.name()
                    + "完成！ " + TASK_COMBO_INTERVAL + "問目ボーナス×" + times);
            boosts.add(boost("コンボ", times, itemEvents));
        }

        // 3. 満席ラッシュベル（3問クリアごとに次の3問が×2.5〜×4.5）
        CafeItem rushBell = ownedItemWithEffect("rush_multiplier");
        if ((trigger.equals("task") || reviewHits) && rushBell != null) {
            int remaining = reviewHits ? cafeReviewRushRemaining : cafeRushRemaining;
            int charge = reviewHits ? cafeReviewRushCharge : cafeRushCharge;
            if (remaining > 0) {
                int rushPercent = currentRushMultiplierPercent();
                rewardedCash = applyPercent(rewardedCash, rushPercent);
                remaining--;
                synergyTriggerCount++;
                itemEvents.add("🔥 満席ラッシュ発動！ 獲得コイン×"
                        + formatPercentAsMultiplier(rushPercent)
                        + (remaining > 0 ? "（残り" + remaining + "問）" : "（ラッシュ終了）"));
                boosts.add(boost("満席ラッシュ", rushPercent / 100.0, itemEvents));
            } else {
                charge++;
                if (charge >= RUSH_TRIGGER_TASKS) {
                    charge = 0;
                    remaining = RUSH_DURATION_TASKS;
                    itemEvents.add("🔥 満席ラッシュ突入！次の" + RUSH_DURATION_TASKS
                            + "問が×" + formatPercentAsMultiplier(currentRushMultiplierPercent()));
                }
            }
            if (reviewHits) {
                cafeReviewRushRemaining = remaining;
                cafeReviewRushCharge = charge;
            } else {
                cafeRushRemaining = remaining;
                cafeRushCharge = charge;
            }
        }

        Cleared clearedTask = taskKey == null ? null : learningRecord.cleared(taskKey);

        // 4. VIP招待状（8回に1回ほど、予告なしで来店する。ヒントを使ったかどうかでは変わらない）
        CafeItem vipCard = ownedItemWithEffect("vip_guest");
        if (vipCard != null && isVipVisit(cafeRewardSequence)) {
            int vipPercent = vipCard.effectValue("vip_guest");
            rewardedCash = applyPercent(rewardedCash, vipPercent);
            synergyTriggerCount++;
            itemEvents.add("🎩 VIP客が来店！ 獲得コイン×" + formatPercentAsMultiplier(vipPercent));
            boosts.add(boost("VIP客", vipPercent / 100.0, itemEvents));
        }

        // 5. 極上エスプレッソの雫（コンボ・ラッキー・ラッシュ・VIPの同時発動でさらに×2。指揮台があれば、1つ重なるごとに×2ずつ）
        CafeItem espressoSynergy = ownedItemWithEffect("combo_synergy");
        if (espressoSynergy != null && synergyTriggerCount >= 2) {
            CafeItem podium = ownedItemWithEffect("synergy_growth");
            int times = espressoSynergy.effectValue("combo_synergy") * (podium == null ? 1
                    : (int) Math.pow(podium.effectValue("synergy_growth"), synergyTriggerCount - 2));
            rewardedCash *= times;
            itemEvents.add((podium == null ? "⚡ " + espressoSynergy.name() : podium.emoji() + " " + podium.name())
                    + " 同時発動ボーナス（" + synergyTriggerCount + "つ同時）！ さらに×" + times);
            synergyBoost = boost("同時発動", times, itemEvents);
        }

        // 6. 復習ブーストブレンド（復習→新規の黄金ループで×2）
        CafeItem reviewBoost = ownedItemWithEffect("review_next_boost");
        if (trigger.equals("task") && reviewBoost != null && cafeReviewBoostReady) {
            int boostPercent = reviewBoost.effectValue("review_next_boost");
            rewardedCash = applyPercent(rewardedCash, boostPercent);
            cafeReviewBoostReady = false;
            itemEvents.add("☕ " + reviewBoost.name()
                    + "発動！復習の成果で×" + formatPercentAsMultiplier(boostPercent));
            boosts.add(boost("復習の成果", boostPercent / 100.0, itemEvents));
        }

        // 7. 思い出しのマドレーヌ（復習一発正解×2）
        CafeItem madeleine = ownedItemWithEffect("review_recall_double");
        if (trigger.equals("review") && cleanRecall && madeleine != null) {
            int times = madeleine.effectValue("review_recall_double");
            rewardedCash *= times;
            itemEvents.add(madeleine.emoji() + " " + madeleine.name()
                    + "で一発で思い出せた×" + times);
            boosts.add(boost("一発で思い出せた", times, itemEvents));
        }

        // 8. 一発仕上げのタンパー（ヒントなし・1回提出で+50%）
        CafeItem tamper = ownedItemWithEffect("first_try_percent");
        if (trigger.equals("task") && tamper != null && clearedTask != null
                && clearedTask.hintsUsed() == 0 && clearedTask.attempts() <= 1) {
            int percent = tamper.effectValue("first_try_percent");
            rewardedCash = applyPercent(rewardedCash, 100L + percent);
            itemEvents.add(tamper.emoji() + " " + tamper.name() + "で一発クリア+" + percent + "%");
            boosts.add(boost("一発クリア", (100 + percent) / 100.0, itemEvents));
        }

        // 9. 粘りのドリッパー（失敗した問題を別の日に失敗なしで解いたとき×2。1問につき1回）
        CafeItem dripper = ownedItemWithEffect("overcome_double");
        if (justOvercame && dripper != null) {
            int times = dripper.effectValue("overcome_double");
            rewardedCash *= times;
            itemEvents.add(dripper.emoji() + " " + dripper.name()
                    + "でつまずきを克服！ 獲得コイン×" + times);
            boosts.add(boost("つまずき克服", times, itemEvents));
        }

        // 10. ひらめきメガホン（クイズ×25）
        CafeItem quizMegaphone = ownedItemWithEffect("quiz_multiplier");
        if (trigger.equals("quiz") && quizMegaphone != null) {
            int times = quizMegaphone.effectValue("quiz_multiplier");
            rewardedCash *= times;
            itemEvents.add(quizMegaphone.emoji() + " " + quizMegaphone.name()
                    + "で正解チップ×" + times);
        }

        // 11. 祝福のホールケーキ（章制覇×5）
        CafeItem chapterCake = ownedItemWithEffect("chapter_percent");
        if (trigger.equals("chapter") && chapterCake != null) {
            int percent = chapterCake.effectValue("chapter_percent");
            rewardedCash = applyPercent(rewardedCash, percent);
            itemEvents.add(chapterCake.emoji() + " " + chapterCake.name()
                    + "で章制覇ボーナス×" + formatPercentAsMultiplier(percent));
            boosts.add(boost("祝福のケーキ", percent / 100.0, itemEvents));
        }

        // 12. いつも掛かる倍率（編制覇レリック・生涯学習トロフィー・終盤プロジェクト）
        rewardedCash = coins(Math.floor(rewardedCash * alwaysOnMultiplier()));
        CafeItem lifelongTrophy = ownedItemWithEffect("item_count_bonus");
        if (lifelongTrophy != null) {
            itemEvents.add(lifelongTrophy.emoji() + " " + lifelongTrophy.name()
                    + "で全報酬+" + trophyBonusPercent() + "%（" + cafeItems.size() + "個所持）");
        }

        earn(rewardedCash, itemEvents);
        cafeCups = saturatedAdd(cafeCups, cups);

        saver.soon();
        boosts.addAll(luckyBoosts);
        if (synergyBoost != null) {
            boosts.add(synergyBoost);
        }
        return new CafeAward(rewardedCash, cups, baseCash, List.copyOf(itemEvents),
                startCash(rewardedCash, boosts), rewardSteps(rewardedCash, boosts));
    }

    /** 学習の報酬を受け取り、累計売上の桁を突破したらお祝いを足す。 */
    private void earn(double cash, List<String> events) {
        double lifetimeBefore = cafeLifetimeCash;
        cafeCash = coins(cafeCash + cash);
        cafeLifetimeCash = coins(cafeLifetimeCash + cash);
        for (CafeCatalog.CashMilestone milestone : CafeCatalog.CASH_MILESTONES) {
            if (lifetimeBefore < milestone.threshold() && cafeLifetimeCash >= milestone.threshold()) {
                events.add("🎉 累計売上 " + milestone.label() + "突破！");
            }
        }
    }

    /** この回だけ掛かった倍率1つ。いつも掛かる倍率（クイズのメガホン・トロフィーなど）は入れない。 */
    private record Boost(String name, double times, String event) {
    }

    private static Boost boost(String name, double times, List<String> itemEvents) {
        return new Boost(name, times, itemEvents.get(itemEvents.size() - 1));
    }

    private static double startCash(double finalCash, List<Boost> boosts) {
        double times = 1.0;
        for (Boost boost : boosts) {
            times *= boost.times();
        }
        return Math.max(boosts.isEmpty() ? finalCash : 1.0, Math.floor(finalCash / times));
    }

    /** 倍率を1つ掛けるたびの額。最後の段は、受け取った額とぴったり同じにする。 */
    private static List<ProgressStore.RewardStep> rewardSteps(double finalCash, List<Boost> boosts) {
        List<ProgressStore.RewardStep> steps = new ArrayList<>();
        double cash = startCash(finalCash, boosts);
        for (Boost boost : boosts) {
            cash = Math.min(finalCash, Math.floor(cash * boost.times()));
            steps.add(new ProgressStore.RewardStep(boost.name(), boost.times(), cash, boost.event()));
        }
        if (!steps.isEmpty()) {
            ProgressStore.RewardStep last = steps.get(steps.size() - 1);
            steps.set(steps.size() - 1, new ProgressStore.RewardStep(
                    last.name(), last.times(), finalCash, last.event()));
        }
        return List.copyOf(steps);
    }

    /** どの学習報酬にも同じだけ掛かる倍率。 */
    private double alwaysOnMultiplier() {
        double multiplier = 1.0;
        for (String effect : List.of("part_reward_percent", "part_reward_percent_2", "part_reward_percent_3", "crown_percent")) {
            multiplier *= relicMultiplier(effect);
        }
        return multiplier * (100.0 + trophyBonusPercent()) / 100.0
                * cafeInvestmentMultiplier() * storeGrowthMultiplier() * (100.0 + luckyGrowthPercent()) / 100.0;
    }

    /** のれん分けの大ちょうちんの倍率。店舗100店ごとに×1.05が重なる。 */
    private double storeGrowthMultiplier() {
        CafeItem lantern = ownedItemWithEffect("store_growth");
        return lantern == null ? 1.0
                : Math.pow((100.0 + lantern.effectValue("store_growth")) / 100.0, cafeStores / 100);
    }

    /** うわさの伝書バトが育てた、全報酬の上乗せ（%）。 */
    private double luckyGrowthPercent() {
        CafeItem pigeon = ownedItemWithEffect("lucky_growth");
        return pigeon == null ? 0 : (double) cafeLuckyGrowth * pigeon.effectValue("lucky_growth");
    }

    private double relicMultiplier(String effect) {
        CafeItem relic = ownedItemWithEffect(effect);
        return relic == null ? 1.0 : (100.0 + relic.effectValue(effect)) / 100.0;
    }

    /** 生涯学習トロフィーの上乗せ（所持スペシャルアイテム1個につき+6%）。 */
    private int trophyBonusPercent() {
        CafeItem trophy = ownedItemWithEffect("item_count_bonus");
        return trophy == null ? 0 : cafeItems.size() * trophy.effectValue("item_count_bonus");
    }

    /** 大当たりの倍率の書き方（×135・×32,805）。 */
    private static String timesText(double times) {
        return String.format(java.util.Locale.ROOT, "%,.0f", times);
    }

    private static String formatPercentAsMultiplier(int percent) {
        if (percent % 100 == 0) {
            return String.valueOf(percent / 100);
        }
        return String.valueOf(percent / 100.0);
    }

    private boolean isCafeItemDiscovered(CafeItem item) {
        if (item.byAchievement()) {
            return cafeAchievements.contains(item.unlockAchievement());
        }
        return learningRecord.clearedTaskCount() >= item.unlockStars()
                && cafeLifetimeCash >= item.unlockLifetimeCash();
    }

    int ensureCafeCompletionCatchUp(
            int currentCurriculumClearedTasks, int totalTaskCount) {
        if (totalTaskCount > 0) {
            // ★は教材から消えた問題のぶんも数えているので、いまの教材の外で取った★を足す
            reachableStars = learningRecord.clearedTaskCount() - currentCurriculumClearedTasks + totalTaskCount;
        }
        if (totalTaskCount <= 0 || currentCurriculumClearedTasks < totalTaskCount) {
            return 0;
        }
        boolean first = cafeAchievements.add(CafeCatalog.ALL_CLEARED);
        int added = 0;
        for (CafeItem item : CafeCatalog.ITEMS) {
            if (item.unlockAchievement().equals(CafeCatalog.ALL_CLEARED) && cafeItems.add(item.id())) {
                added++;
            }
        }
        if (first || added > 0) {
            saver.soon();
        }
        return added;
    }

    /** 制覇した編に対応する伝説レリックの解放条件を記録する。 */
    private boolean syncPartAchievements(CafeLearningProgress learning) {
        if (learning == null || learning.clearedParts().isEmpty()) {
            return false;
        }
        boolean changed = false;
        for (String partId : learning.clearedParts()) {
            String key = "part:" + partId;
            if (CafeCatalog.ACHIEVEMENT_NOTES.containsKey(key)) {
                changed |= cafeAchievements.add(key);
            }
        }
        return changed;
    }

    boolean refreshCafeAchievements() {
        int busiestDay = learningRecord.busiestDayClears();
        if (LearningDay.todayText().equals(cafeMasteryDay)) {
            Set<String> todayTasks = new LinkedHashSet<>(cafeMasteryDayTasks);
            todayTasks.addAll(learningRecord.clearedKeysOn(cafeMasteryDay));
            busiestDay = Math.max(busiestDay, todayTasks.size());
        }
        int clearedCount = learningRecord.clearedTaskCount();
        boolean changed = award("same_day_15",
                busiestDay >= SAME_DAY_UNLOCK || clearedCount >= CONBO_STARS_UNLOCK);
        changed |= award("streak_7",
                learningRecord.longestClearStreak() >= STREAK_UNLOCK_DAYS
                        || cafeMasteryTasks.size() >= STREAK_FALLBACK_REVIEWS);
        changed |= award("quiz_streak_20",
                cafeQuizFirstStreak >= QUIZ_STREAK_ITEM_RUN
                        || cafeQuizMasteryRun.size() >= QUIZ_STREAK_ITEM_RUN);
        changed |= award("store_5", cafeStores >= 5);
        changed |= award("persistent_clear", cafeOvercomeTasks.size() >= OVERCOME_UNLOCK_TASKS);
        changed |= award("rush_unlock", clearedCount >= RUSH_UNLOCK_STARS);
        changed |= award("review_10", cafeMasteryTasks.size() >= REVIEW_BOOST_UNLOCK_TASKS);
        changed |= award("review_200", cafeMasteryTasks.size() >= REVIEW_MASTERY_ITEM_TASKS);
        changed |= award("all_part_relics", ownedPartRelics() == CafeCatalog.PART_RELICS);
        changed |= award("flawless_25",
                learningRecord.bestFlawlessRun() >= FLAWLESS_ITEM_RUN
                        || cafeMasteryTaskRun.size() >= FLAWLESS_ITEM_RUN);
        return changed;
    }

    /** 編クリアの記念品を、いくつ持っているか。 */
    private int ownedPartRelics() {
        return (int) CafeCatalog.ITEMS.stream()
                .filter(item -> item.partRelic() && cafeItems.contains(item.id())).count();
    }

    void noteChapterAchievements(List<String> chapterTaskKeys) {
        if (chapterTaskKeys.isEmpty()) {
            return;
        }
        boolean hintFree = true;
        boolean sameDay = true;
        String firstDay = null;
        for (String key : chapterTaskKeys) {
            Cleared c = learningRecord.cleared(key);
            if (c == null) {
                return;
            }
            if (c.hintsUsed() > 0) {
                hintFree = false;
            }
            if (firstDay == null) {
                firstDay = c.clearedAt();
            } else if (!firstDay.equals(c.clearedAt())) {
                sameDay = false;
            }
        }
        boolean masteredInReview = cafeMasteryTasks.containsAll(chapterTaskKeys);
        boolean masteredToday = LearningDay.todayText().equals(cafeMasteryDay)
                && cafeMasteryDayTasks.containsAll(chapterTaskKeys);
        boolean changed = award("chapter_no_hint", hintFree || masteredInReview);
        changed |= award("chapter_one_day", sameDay || masteredToday);
        if (changed) {
            saver.soon();
        }
    }

    private boolean award(String achievement, boolean reached) {
        return reached && cafeAchievements.add(achievement);
    }

    private boolean drawLuckyCoinUnlock() {
        if (cafeAchievements.contains("lucky_coin_draw")) {
            return false;
        }
        cafeLuckyCoinUnlockDrawCount = saturatedAdd(cafeLuckyCoinUnlockDrawCount, 1L);
        if (cafeLuckyCoinUnlockDrawCount >= LUCKY_COIN_UNLOCK_GUARANTEE_DRAWS
                || isLuckyUnlockHit(cafeLuckyCoinUnlockSeed, cafeLuckyCoinUnlockDrawCount)) {
            cafeAchievements.add("lucky_coin_draw");
        }
        return true;
    }

    private static boolean isLuckyHit(long sequence, int chancePercent) {
        long value = sequence ^ ((long) "lucky_coin".hashCode() << 32);
        return isLuckyValue(value, chancePercent);
    }

    /**
     * 大当たりが何回連鎖したか。1回ごとに {@link #luckyChainPercent()} の確率で続き、回数に決まった上限は無い。
     * 予告が無いので、特定の問題や章を残しておいて狙うことはできない。
     */
    private int luckyChain(long sequence) {
        int chance = luckyChainPercent();
        int chain = 0;
        while (chain < MAX_LUCKY_CHAIN && isLuckyValue(
                (sequence * 31L + chain * 0x9e3779b97f4a7c15L)
                        ^ ((long) "golden_lucky_coin".hashCode() << 32), chance)) {
            chain++;
        }
        return chain;
    }

    private boolean isVipVisit(long sequence) {
        return isLuckyValue(sequence ^ ((long) "vip_guest_card".hashCode() << 32), VIP_GUEST_CHANCE_PER_MILLE, 1_000L);
    }

    /** 大当たりが連鎖する確率（%）。黄金のラッキーコインが無ければ0。 */
    private int luckyChainPercent() {
        CafeItem golden = ownedItemWithEffect("super_lucky");
        return golden == null ? 0 : LUCKY_CHAIN_PERCENT;
    }

    private static boolean isLuckyUnlockHit(long seed, long sequence) {
        long value = seed ^ ((long) "lucky_coin_unlock".hashCode() << 32)
                ^ Long.rotateLeft(sequence * 0x9e3779b97f4a7c15L, 17);
        return isLuckyValue(value, LUCKY_COIN_UNLOCK_CHANCE_PER_MILLE, 1_000L);
    }

    private static boolean isLuckyValue(long value, int chancePercent) {
        return isLuckyValue(value, chancePercent, 100L);
    }

    private static boolean isLuckyValue(long value, int chance, long buckets) {
        value ^= value >>> 33;
        value *= 0xff51afd7ed558ccdL;
        value ^= value >>> 33;
        value *= 0xc4ceb9fe1a85ec53L;
        value ^= value >>> 33;
        return Long.remainderUnsigned(value, buckets) < chance;
    }

    private CafeItem ownedItemWithEffect(String effectType) {
        for (CafeItem item : CafeCatalog.ITEMS) {
            if (item.hasEffect(effectType) && cafeItems.contains(item.id())) {
                return item;
            }
        }
        return null;
    }

    private int effectiveLuckyChancePercent() {
        CafeItem luckyCoin = ownedItemWithEffect("lucky_double");
        if (luckyCoin == null) {
            return 0;
        }
        int base = luckyCoin.effectValue("lucky_chance");
        CafeItem parallelBonus = ownedItemWithEffect("lucky_chance_bonus");
        return parallelBonus == null ? base : base + parallelBonus.effectValue("lucky_chance_bonus");
    }

    private int currentRushMultiplierPercent() {
        CafeItem upgrade = ownedItemWithEffect("rush_upgrade_multiplier");
        if (upgrade != null) {
            return upgrade.effectValue("rush_upgrade_multiplier");
        }
        CafeItem bell = ownedItemWithEffect("rush_multiplier");
        return bell == null ? 100 : bell.effectValue("rush_multiplier");
    }

    private int cafeSalesBonusPercent() {
        int base = cafeEffectTotal("sales");
        CafeItem boost = ownedItemWithEffect("sales_track_multiplier");
        return boost == null ? base : (int) applyPercent(base, boost.effectValue("sales_track_multiplier"));
    }

    private int cafeReviewBonusPercent() {
        return cafeEffectTotal("review");
    }

    private int cafeExtraCups() {
        return cafeEffectTotal("cups");
    }

    private int cafeChapterBonusPercent() {
        return cafeEffectTotal("chapter");
    }

    private int cafeQuizTipPercent() {
        return cafeEffectTotal("tips");
    }

    private int cafeEffectTotal(String effectType) {
        CafeUpgrade equipped = currentCafeUpgrade(effectType);
        return equipped == null ? 0 : equipped.effectValue();
    }

    private CafeUpgrade currentCafeUpgrade(String effectType) {
        CafeUpgrade current = null;
        for (CafeUpgrade upgrade : CafeCatalog.UPGRADES) {
            if (cafeUpgrades.contains(upgrade.id())
                    && upgrade.effectType().equals(effectType)
                    && (current == null || upgrade.tier() > current.tier())) {
                current = upgrade;
            }
        }
        return current;
    }

    /** 5系統すべてのうち最も低いRank。全系統が未導入なら0。 */
    private int minEquipmentRank() {
        int min = Integer.MAX_VALUE;
        for (String track : MAIN_TRACKS) {
            CafeUpgrade u = currentCafeUpgrade(track);
            min = Math.min(min, u == null ? 0 : u.tier());
        }
        return min == Integer.MAX_VALUE ? 0 : min;
    }

    private int tracksBelowRank(int targetRank) {
        int count = 0;
        for (String track : MAIN_TRACKS) {
            CafeUpgrade u = currentCafeUpgrade(track);
            if ((u == null ? 0 : u.tier()) < targetRank) {
                count++;
            }
        }
        return count;
    }

    private long synergyMultiplierBasisPoints() {
        CafeCatalog.SynergyTier tier = CafeCatalog.synergyForMinRank(minEquipmentRank());
        return tier == null ? 10_000L : tier.multiplierBasisPoints();
    }

    private long cupsPerOrderWithUpgrades() {
        long base = currentShop().cupsPerOrder()
                + (long) cafeExtraCups();
        CafeItem streamPipe = ownedItemWithEffect("cups_multiplier");
        return streamPipe == null ? base : saturatedMultiply(base, streamPipe.effectValue("cups_multiplier"));
    }

    /** 移動販売トラック（+15%, 最低+2店舗）とエンタープライズ総本店（×1.4）を反映した実効店舗数。 */
    private long effectiveStoreCount() {
        long stores = cafeStores;
        CafeItem truck = ownedItemWithEffect("store_bonus_percent");
        if (truck != null) {
            long pctGain = applyPercent(stores, truck.effectValue("store_bonus_percent"));
            stores = saturatedAdd(stores, Math.max(2L, pctGain));
        }
        CafeItem hq = ownedItemWithEffect("store_multiplier_percent");
        if (hq != null) {
            stores = applyPercent(stores, hq.effectValue("store_multiplier_percent"));
        }
        return stores;
    }

    private long cupsPerNetworkOrderWithUpgrades() {
        return saturatedMultiply(cupsPerOrderWithUpgrades(), effectiveStoreCount());
    }

    private double cafeCashForCups(long cups, CafeLearningProgress learning) {
        double cash = applyPercent((double) cups * CUP_PRICE, 100L + cafeSalesBonusPercent());
        cash = applyBasisPoints(cash, synergyMultiplierBasisPoints());
        cash = applyBasisPoints(cash, cafeBrandMultiplierBasisPoints(learning));
        cash = applyPercent(cash, 100L + cafeComfortPercent());
        return Math.floor(cash);
    }

    /** 飾りが上げた店の居心地（%）。どれを置いているかには関係なく、持っている数で決まる。 */
    private int cafeComfortPercent() {
        return cafeDecor.size() * CafeCatalog.COMFORT_PERCENT_PER_DECOR;
    }

    /**
     * 複利＋基礎加算のハイブリッドブランド倍率。
     * 後半の章をクリアするほど伸び幅が大きくなり、最後までインフレが加速する。
     */
    private long cafeBrandMultiplierBasisPoints(CafeLearningProgress learning) {
        int tasks = Math.max(0, learning.masteredChapterTasks());
        long compound = Math.round(10_000.0 * (Math.pow(FIRST_CLEAR_BRAND_COMPOUND_RATE,
                tasks) - 1.0));
        long linear = saturatedMultiply(tasks, FIRST_CLEAR_BRAND_LINEAR_BP);
        long firstClear = saturatedAdd(10_000L, saturatedAdd(compound, linear));
        return saturatedAdd(firstClear, cafeReviewBrandBasisPoints());
    }

    /** 復習が育てたブランド倍率。復習ノート（×4）が乗っても初回クリア1問の伸びを下回る。 */
    private long cafeReviewBrandBasisPoints() {
        int tasks = cafeMasteryTasks.size();
        if (tasks <= 0) {
            return 0L;
        }
        CafeItem note = ownedItemWithEffect("review_brand_multiplier");
        int mult = note == null ? 1 : note.effectValue("review_brand_multiplier");
        long effective = saturatedMultiply(tasks, mult);
        long compound = Math.round(10_000.0 * (Math.pow(REVIEW_BRAND_COMPOUND_RATE,
                effective) - 1.0));
        long linear = saturatedMultiply(effective, REVIEW_BRAND_LINEAR_BP);
        return saturatedAdd(compound, linear);
    }

    private int currentCafeStoreLimit() {
        return storeLimitAt(learningRecord.clearedTaskCount());
    }

    private static int storeLimitAt(int stars) {
        int last = STORE_UNLOCK_STARS.length - 1;
        if (stars >= STORE_UNLOCK_STARS[last]) {
            return STORE_LIMITS[last];
        }
        int step = -1;
        while (stars >= STORE_UNLOCK_STARS[step + 1]) {
            step++;
        }
        if (step < 0) {
            return 1;
        }
        int width = STORE_UNLOCK_STARS[step + 1] - STORE_UNLOCK_STARS[step];
        int passed = (stars - STORE_UNLOCK_STARS[step]) / STORE_UNLOCK_INTERVAL * STORE_UNLOCK_INTERVAL;
        return STORE_LIMITS[step] + (STORE_LIMITS[step + 1] - STORE_LIMITS[step]) * passed / width;
    }

    private boolean cafeInvestmentVisible() {
        return cafeInvestmentLevel > 0
                || learningRecord.clearedTaskCount() >= ENDGAME_INVESTMENT_START_STARS
                        + ENDGAME_INVESTMENT_STAR_INTERVAL;
    }

    /** 次の大型プロジェクト。いまの教材を全部解いても届かない段なら null（教材が増えれば、また出る）。 */
    private CafeInvestment nextCafeInvestment() {
        int level = cafeInvestmentLevel + 1;
        int requiredStars = ENDGAME_INVESTMENT_START_STARS
                + level * ENDGAME_INVESTMENT_STAR_INTERVAL;
        if (requiredStars > reachableStars) {
            return null;
        }
        return new CafeInvestment(
                level,
                cafeInvestmentName(level),
                cafeInvestmentEmoji(level),
                cafeInvestmentDescription(level),
                requiredStars,
                cafeInvestmentCost(level));
    }

    private static double cafeInvestmentCost(int level) {
        double cost = ENDGAME_INVESTMENT_BASE_COST;
        for (int i = 1; i < level; i++) {
            cost *= ENDGAME_INVESTMENT_STEP;
        }
        return twoDigits(cost);
    }

    /** 値札を読みやすくするため、上から2桁に丸める（2.3京・39京）。 */
    private static double twoDigits(double cost) {
        double unit = Math.pow(10, Math.floor(Math.log10(cost)) - 1);
        return coins(Math.rint(cost / unit) * unit);
    }

    /** 終盤プロジェクトが、全報酬に掛ける倍率。 */
    private double cafeInvestmentMultiplier() {
        return Math.pow(ENDGAME_INVESTMENT_MULTIPLIER, cafeInvestmentLevel);
    }

    private static String cafeInvestmentName(int level) {
        return switch (level) {
            case 1 -> "クラウド・フラッグシップ拠点";
            case 2 -> "グローバル可観測性タワー";
            case 3 -> "Java Café 設計ミュージアム";
            case 4 -> "軌道ロースター宇宙港";
            case 5 -> "銀河開発者サミット会場";
            case 6 -> "永遠のJavaマイスター聖堂";
            case 7 -> "時空アーカイブ焙煎所";
            case 8 -> "マルチバース・コーヒー連合本部";
            default -> "Javaコミュニティ伝説基金 第" + (level - 8) + "期";
        };
    }

    private static String cafeInvestmentEmoji(int level) {
        return switch (level) {
            case 1 -> "☁️";
            case 2 -> "🛰️";
            case 3 -> "🏛️";
            case 4 -> "🚀";
            case 5 -> "🌌";
            case 6 -> "👑";
            case 7 -> "⏳";
            case 8 -> "🪐";
            default -> "✨";
        };
    }

    private static String cafeInvestmentDescription(int level) {
        String bonus = "（完了すると、すべての報酬がさらに×" + ENDGAME_INVESTMENT_MULTIPLIER + "）";
        return switch (level) {
            case 1 -> "本番運用の学びを結集したフラッグシップ拠点を開設します。" + bonus;
            case 2 -> "世界中の店舗をリアルタイムで見守る管制タワーを建てます。" + bonus;
            case 3 -> "要件定義から保守までの設計知見を称える記念館を建てます。" + bonus;
            case 4 -> "宇宙軌道から香り高い豆を届ける次世代拠点を建造します。" + bonus;
            case 5 -> "全編を学び抜く開発者たちが集う巨大サミットを開催します。" + bonus;
            case 6 -> "Java Caféの歴史に名を刻む最高峰の聖堂を完成させます。" + bonus;
            default -> "次世代の学習者とJavaコミュニティの未来へ投資します。" + bonus;
        };
    }

    private Map<String, Object> cafeInvestmentToClientJson(CafeInvestment investment) {
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("level", investment.level());
        value.put("name", investment.name());
        value.put("emoji", investment.emoji());
        value.put("description", investment.description());
        value.put("requiredStars", investment.requiredStars());
        value.put("cost", investment.cost());
        value.put("available", learningRecord.clearedTaskCount() >= investment.requiredStars());
        value.put("completedLevel", cafeInvestmentLevel);
        return value;
    }

    private Integer nextCafeStoreUnlockStars() {
        for (int stars = learningRecord.clearedTaskCount() + 1;
                stars <= STORE_UNLOCK_STARS[STORE_UNLOCK_STARS.length - 1]; stars++) {
            if (storeLimitAt(stars) > cafeStores) {
                return stars;
            }
        }
        return null;
    }

    private int nextCafeStoreGain(int storeLimit) {
        int remaining = Math.min(MAX_CAFE_STORES, storeLimit) - cafeStores;
        int growth = Math.max(1, (cafeStores + 1) / 2);
        return Math.min(remaining, growth);
    }

    /**
     * 1店舗目から2,048店舗まで滑らかに上がる出店費。
     * 序盤は1〜2章で2店舗目へ手が届き、終盤は数京〜十数京の大きな使い道になる。
     */
    private double nextCafeExpansionCost() {
        double baseCost;
        if (cafeStores == 1) {
            baseCost = 18_000L;
        } else if (cafeStores == 2) {
            baseCost = 85_000L;
        } else if (cafeStores == 3) {
            baseCost = 280_000L;
        } else if (cafeStores == 4) {
            baseCost = 750_000L;
        } else {
            baseCost = Math.rint(EXPANSION_COST_BASE * Math.pow(cafeStores, EXPANSION_COST_EXPONENT));
        }
        CafeItem map = ownedItemWithEffect("expansion_discount");
        return map == null
                ? baseCost
                : discountedCost(baseCost, map.effectValue("expansion_discount"));
    }

    private double cafeUpgradeCost(CafeUpgrade upgrade) {
        return discountedCost(upgrade.cost(), equipmentDiscountPercent());
    }

    private double cafeAutomationCost(CafeAutomation automation) {
        return discountedCost(automation.cost(), equipmentDiscountPercent());
    }

    private int equipmentDiscountPercent() {
        CafeItem toolbox = ownedItemWithEffect("equipment_discount");
        return toolbox == null ? 0 : toolbox.effectValue("equipment_discount");
    }

    private int reviewedTaskPercent() {
        int reviewable = 0;
        for (String key : learningRecord.clearedKeys()) {
            if (!Lesson.isConceptKey(key)) {
                reviewable++;
            }
        }
        if (reviewable == 0) {
            return 0;
        }
        int reviewed = 0;
        for (String key : cafeMasteryTasks) {
            if (learningRecord.cleared(key) != null) {
                reviewed++;
            }
        }
        return Math.min(100, reviewed * 100 / reviewable);
    }

    private CafeAutomation currentCafeAutomation() {
        CafeAutomation current = null;
        for (CafeAutomation automation : CafeCatalog.AUTOMATION) {
            if (cafeAutomationUpgrades.contains(automation.id())
                    && (current == null || automation.tier() > current.tier())) {
                current = automation;
            }
        }
        return current;
    }

    private double cafePassiveCashPerMinute(CafeLearningProgress learning) {
        CafeAutomation automation = currentCafeAutomation();
        if (automation == null) {
            return 0;
        }
        return Math.max(1.0, applyBasisPoints(usualTaskCash(learning), automation.rateBasisPointsPerMinute()));
    }

    private double cafePassiveCashCap(CafeLearningProgress learning) {
        return applyBasisPoints(usualTaskCash(learning), PASSIVE_CASH_CAP_BASIS_POINTS);
    }

    /**
     * ふだんの1問で入る額。いつも掛かる倍率と、決まった間隔で必ず起きるコンボ・満席ラッシュの平均まで含める。
     *
     * <p>自動売上はこの額を元にする。基本の売上だけを元にしていた頃は、倍率が重なる終盤ほど学習の報酬から
     * 引き離され、最後の数段は買っても元が取れなかった。大当たりとVIP客は運なので、ここには入れない。</p>
     */
    private double usualTaskCash(CafeLearningProgress learning) {
        return Math.floor(cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning)
                * alwaysOnMultiplier() * steadyHitMultiplier());
    }

    /** コンボと満席ラッシュが、平均すると1問の報酬を何倍にしているか。 */
    private double steadyHitMultiplier() {
        CafeItem comboBook = ownedItemWithEffect("task_combo");
        CafeItem synergy = ownedItemWithEffect("combo_synergy");
        double comboShare = comboBook == null ? 0 : 1.0 / TASK_COMBO_INTERVAL;
        double comboTimes = comboBook == null ? 1 : comboBook.effectValue("task_combo");
        double rushShare = ownedItemWithEffect("rush_multiplier") == null ? 0
                : (double) RUSH_DURATION_TASKS / (RUSH_TRIGGER_TASKS + RUSH_DURATION_TASKS);
        double rushTimes = currentRushMultiplierPercent() / 100.0;
        double bothTimes = comboTimes * rushTimes * (synergy == null ? 1 : synergy.effectValue("combo_synergy"));
        return (1 - comboShare) * (1 - rushShare)
                + comboShare * (1 - rushShare) * comboTimes
                + (1 - comboShare) * rushShare * rushTimes
                + comboShare * rushShare * bothTimes;
    }

    private void resetCafePassiveClock() {
        if (cafePassiveSessionId != null) {
            cafePassiveLastTickNanos = System.nanoTime();
            cafePassiveRemainder = 0;
        }
    }

    private static double discountedCost(double cost, int discountPercent) {
        return Math.max(1.0, applyPercent(cost, 100L - discountPercent));
    }

    private static long applyPercent(long value, long percent) {
        if (value <= 0 || percent <= 0) {
            return 0L;
        }
        long q = value / 100L;
        long r = value % 100L;
        long high = saturatedMultiply(q, percent);
        long low = saturatedMultiply(r, percent) / 100L;
        return saturatedAdd(high, low);
    }

    /** コインの割合計算。1コイン未満は切り捨てる。 */
    private static double applyPercent(double value, long percent) {
        return value <= 0 || percent <= 0 ? 0.0 : Math.floor(value * percent / 100.0);
    }

    private static double applyBasisPoints(double value, long basisPoints) {
        return value <= 0 || basisPoints <= 0 ? 0.0 : Math.floor(value * basisPoints / 10_000.0);
    }

    /** 足し算や掛け算を重ねても無限大にしない（JSON に書けず、進捗が壊れるため）。ふつうは届かない。 */
    private static double coins(double value) {
        return Math.min(1e300, value);
    }

    private static long ceilDivide(long value, long divisor) {
        if (value <= 0) {
            return 0;
        }
        return saturatedAdd(value, divisor - 1L) / divisor;
    }

    private static long saturatedMultiply(long a, long b) {
        try {
            return Math.multiplyExact(a, b);
        } catch (ArithmeticException e) {
            return Long.MAX_VALUE;
        }
    }

    private static long saturatedAdd(long a, long b) {
        try {
            return Math.addExact(a, b);
        } catch (ArithmeticException e) {
            return Long.MAX_VALUE;
        }
    }
}
