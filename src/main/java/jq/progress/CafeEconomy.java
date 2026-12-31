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
 *   <li>全8編（672★〜）の最後までインフレが止まらない16段構成（店構え16段・設備5系統×16段・自動営業16段・最大2,048店舗）。</li>
 *   <li>複利ブランド倍率＋全5系統バランス覚醒により、500コインから京（10^16〜10^17）レンジまで痛快に成長。</li>
 *   <li>満席ラッシュ、VIP客、復習ブースト、同時発動ボーナス、超大当たり昇格、全8編制覇レリックなど全25種のスペシャルアイテム。</li>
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

    private static final int CAFE_ECONOMY_VERSION = 43;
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
    private static final double REVIEW_BRAND_COMPOUND_RATE = 1.00055;
    private static final long REVIEW_BRAND_LINEAR_BP = 18L;
    /**
     * 複利で伸びるのは、この問題数まで。それより先は基礎の伸びだけにする。
     * 672は、この上限を入れる前に全問クリアしていた人の問題数（その人の倍率を下げないため）。
     * 複利のままだと、教材を足すほど全員の金額が膨らみ、long の上限へ張り付く。
     */
    private static final int BRAND_COMPOUND_MAX_TASKS = 672;

    /** 復習で戻せる自動売上の枠の上限（問題数ぶん）。 */
    private static final int MAX_REVIEW_PASSIVE_CREDITS = 5;
    private static final int TASK_COMBO_INTERVAL = 5;
    private static final int VIP_GUEST_INTERVAL = 8;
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
     * 終盤の大型プロジェクト。★595から15問ごとに解放する。6段目までは完了ごとに全報酬+15%。
     *
     * <p>7段目からは+3%で、価格も6段目と同じにする。教材が増えるほど段数も増えるので、同じ伸びのままだと、
     * 報酬は long の上限へ、価格は払えない額へ向かっていく。6段目までの値は、すでに買った人のために変えない。</p>
     */
    private static final int ENDGAME_INVESTMENT_START_STARS = 580;
    private static final int ENDGAME_INVESTMENT_STAR_INTERVAL = 15;
    private static final long ENDGAME_INVESTMENT_BASE_COST = 8_000_000_000_000_000L;
    private static final long ENDGAME_INVESTMENT_STEP_NUMERATOR = 16L;
    private static final long ENDGAME_INVESTMENT_STEP_DENOMINATOR = 10L;
    private static final int ENDGAME_INVESTMENT_BONUS_PERCENT_PER_LEVEL = 15;
    private static final int ENDGAME_INVESTMENT_FULL_LEVELS = 6;
    private static final int ENDGAME_INVESTMENT_LATE_BONUS_PERCENT_PER_LEVEL = 3;

    /** ★の進行に応じて段階的に広がる店舗上限（全8編の終わり近くまで伸び続ける）。 */
    private static final int[] STORE_UNLOCK_STARS =
            {4, 18, 40, 75, 115, 160, 210, 265, 320, 375, 430, 485, 535, 590, 645, 695};
    private static final int[] STORE_LIMITS =
            {2, 4, 8, 14, 24, 40, 68, 115, 190, 310, 500, 800, 1_280, 1_600, 1_850, MAX_CAFE_STORES};

    private static final String[] MAIN_TRACKS = {"sales", "cups", "chapter", "tips", "review"};
    private static final long MAX_PASSIVE_TICK_MILLIS = 10_000L;

    private long cafeCash;
    private long cafeCups;
    private long cafeLifetimeCash;
    private long cafeRewardSequence;
    private long cafeLuckyCoinUnlockSeed = ThreadLocalRandom.current().nextLong();
    private long cafeLuckyCoinUnlockDrawCount;
    private long cafeTaskRewardCount;
    private long cafePassiveCashSinceTask;
    private int cafeReviewPassiveCredits;
    private int cafeStores = 1;
    private int cafeInvestmentLevel;
    /** 満席ラッシュのチャージ数（0〜2）と残りラッシュ問数（0〜3）。 */
    private int cafeRushCharge;
    private int cafeRushRemaining;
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
    private final Set<String> rewardedChapters = new LinkedHashSet<>();
    private String cafePassiveSessionId;
    private long cafePassiveLastTickNanos;
    private long cafePassiveRemainder;
    private long cafeLastGuestNanos;
    private boolean cafeGuestServed;
    /** カフェ以外の画面にいる間の売上。次にカフェへ入ったときに知らせて、0へ戻す（残高には入れてある）。 */
    private long cafeAwayAutoCash;
    private long cafeAwayGuestCash;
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

    void loadFrom(Map<String, Object> root, UnaryOperator<String> taskKeyMigration) {
        Map<String, Object> cafe = MiniJson.obj(root, "cafe");
        cafeCash = longOf(cafe, "cash", 0);
        cafeCups = longOf(cafe, "cups", 0);
        if (MiniJson.intOf(cafe, "economyVersion", 1) < 42) {
            cafeCups = saturatedMultiply(cafeCups, 500L);   // 1杯を500コインから1コインへ数え直した
        }
        cafeLifetimeCash = cafe.containsKey("lifetimeCash")
                ? longOf(cafe, "lifetimeCash", cafeCash)
                : Math.max(cafeCash, saturatedMultiply(cafeCups, CUP_PRICE));
        cafeRewardSequence = longOf(cafe, "rewardSequence", 0);
        cafeLuckyCoinUnlockSeed = signedLongOf(
                cafe, "luckyCoinUnlockSeed", cafeLuckyCoinUnlockSeed);
        cafeLuckyCoinUnlockDrawCount = Math.max(
                0L, longOf(cafe, "luckyCoinUnlockDrawCount", 0));
        cafeTaskRewardCount = longOf(cafe, "taskRewardCount", learningRecord.clearedTaskCount());
        cafePassiveCashSinceTask = longOf(cafe, "passiveCashSinceTask", 0);
        cafeReviewPassiveCredits = Math.min(MAX_REVIEW_PASSIVE_CREDITS,
                Math.max(0, MiniJson.intOf(cafe, "reviewPassiveCredits", 0)));
        cafeAwayAutoCash = longOf(cafe, "awayAutoCash", 0);
        cafeAwayGuestCash = longOf(cafe, "awayGuestCash", 0);
        cafeAwayGuests = longOf(cafe, "awayGuests", 0);
        cafeAwayMillis = Math.min(AWAY_GUEST_INTERVAL_MILLIS, longOf(cafe, "awayMillis", 0));
        cafeStores = Math.min(MAX_CAFE_STORES,
                Math.max(1, MiniJson.intOf(cafe, "storeCount", 1)));
        cafeInvestmentLevel = Math.min(1_000,
                Math.max(0, MiniJson.intOf(cafe, "investmentLevel", 0)));
        cafeRushCharge = Math.min(RUSH_TRIGGER_TASKS,
                Math.max(0, MiniJson.intOf(cafe, "rushCharge", 0)));
        cafeRushRemaining = Math.min(RUSH_DURATION_TASKS,
                Math.max(0, MiniJson.intOf(cafe, "rushRemaining", 0)));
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
        cafe.put("rushCharge", cafeRushCharge);
        cafe.put("rushRemaining", cafeRushRemaining);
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
        cafeRushCharge = 0;
        cafeRushRemaining = 0;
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
        rewardedChapters.clear();
        cafePassiveSessionId = null;
        cafePassiveLastTickNanos = 0;
        cafePassiveRemainder = 0;
        cafeGuestServed = false;
        clearAwaySales();
        cafeAwayMillis = 0;
    }

    Object toClientJson(CafeLearningProgress learning) {
        if (syncPartAchievements(learning)) {
            saver.soon();
        }
        CafeCatalog.CafeLevel level = CafeCatalog.levelFor(learningRecord.clearedTaskCount());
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
        cafe.put("maxLevel", CafeCatalog.LEVELS.size());
        cafe.put("levelTitle", level.title());
        cafe.put("levelThreshold", level.threshold());
        cafe.put("nextLevelStars", nextLevel == null ? null : nextLevel.threshold());
        // 「カフェの歩み」に並べる全ランクの称号と必要★
        List<Object> levels = new ArrayList<>();
        for (CafeCatalog.CafeLevel each : CafeCatalog.LEVELS) {
            levels.add(Map.of("level", each.level(), "title", each.title(), "threshold", each.threshold()));
        }
        cafe.put("levels", levels);
        cafe.put("cupsPerOrder", level.cupsPerOrder());
        cafe.put("orderCups", orderCups);
        long nextOrderCash = cafeCashForCups(orderCups, learning);
        cafe.put("nextOrderCash", nextOrderCash);
        cafe.put("effectiveStores", effectiveStoreCount());
        cafe.put("passiveCashPerMinute", cafePassiveCashPerMinute(learning));
        long passiveCap = cafePassiveCashCap(learning);
        cafe.put("passiveCashCap", passiveCap);
        long passiveSpent = Math.max(0L, cafePassiveCashSinceTask
                - saturatedMultiply(nextOrderCash, cafeReviewPassiveCredits));
        cafe.put("passiveCashRemaining", Math.max(0L, passiveCap - passiveSpent));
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
        int vipNextIn = vipOwned
                ? (int) (VIP_GUEST_INTERVAL - (cafeTaskRewardCount % VIP_GUEST_INTERVAL))
                : 0;
        cafe.put("vipOwned", vipOwned);
        cafe.put("vipNextIn", vipNextIn);
        boolean comboOwned = ownedItemWithEffect("task_combo") != null;
        int comboNextIn = comboOwned
                ? (int) (TASK_COMBO_INTERVAL - (cafeTaskRewardCount % TASK_COMBO_INTERVAL))
                : 0;
        cafe.put("comboOwned", comboOwned);
        cafe.put("comboNextIn", comboNextIn);
        cafe.put("reviewBoostReady",
                cafeReviewBoostReady && ownedItemWithEffect("review_next_boost") != null);
        cafe.put("luckyChancePercent", effectiveLuckyChancePercent());
        cafe.put("investmentBonusPercent", cafeInvestmentBonusPercent(cafeInvestmentLevel));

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
        cafe.put("investmentAvailableLevel", currentCafeInvestmentAvailableLevel());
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
            long effectiveCost = cafeUpgradeCost(u);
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
                long projected = projectOrderCashWithUpgrade(u, learning);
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
            long effectiveCost = cafeAutomationCost(item);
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
                locked.put("partRelic", item.unlockAchievement().startsWith("part:"));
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
            value.put("description", item.description());
            value.put("cost", item.cost());
            value.put("discovered", true);
            value.put("unseen", unseen);
            value.put("owned", owned);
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

    private static String itemUnlockHint(CafeItem item) {
        if (item.byAchievement()) {
            return CafeCatalog.ACHIEVEMENT_NOTES.getOrDefault(item.unlockAchievement(), "学習を進めると解放");
        }
        return "★" + item.unlockStars() + " 到達 ＆ 累計売上を達成すると解放";
    }

    /** 指定設備を1段購入した場合の1問売上プレビュー（系統覚醒の切り上がりも反映）。 */
    private long projectOrderCashWithUpgrade(CafeUpgrade candidate, CafeLearningProgress learning) {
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
        long cups = cupsPerNetworkOrderWithUpgrades();
        long cash = cafeCashForCups(cups, learning);
        return addCafeReward("task", cash, cups, taskKey, false, taskKey.equals(cafeJustOvercame));
    }

    CafeAward rewardReview(CafeLearningProgress learning, String taskKey, boolean cleanRecall) {
        syncPartAchievements(learning);
        rollReviewPayDay();
        cafeReviewPaidTasks.add(taskKey);
        return payReview(learning, REVIEW_REWARD_PERCENT, cleanRecall, taskKey);
    }

    CafeAward rewardEarlyReview(
            CafeLearningProgress learning, String taskKey, boolean cleanRecall) {
        syncPartAchievements(learning);
        rollReviewPayDay();
        if (cafeReviewPaidTasks.contains(taskKey)
                || cafeReviewEarlyPaid >= REVIEW_EARLY_REWARD_TASKS_PER_DAY) {
            return CafeAward.NONE;
        }
        cafeReviewEarlyPaid++;
        cafeReviewPaidTasks.add(taskKey);
        return payReview(learning, REVIEW_EARLY_REWARD_PERCENT, cleanRecall, taskKey);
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
            CafeLearningProgress learning, int percent, boolean cleanRecall, String taskKey) {
        long taskCash = cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning);
        long base = applyPercent(taskCash, percent);
        long cash = applyPercent(base, 100L + cafeReviewBonusPercent());
        long cap = applyPercent(taskCash, REVIEW_REWARD_MAX_PERCENT);
        return addCafeReward("review", Math.min(cash, cap), 0, null, cleanRecall,
                taskKey.equals(cafeJustOvercame));
    }

    private int reviewEarlyRewardLeft() {
        if (!LearningDay.todayText().equals(cafeReviewPaidDay)) {
            return REVIEW_EARLY_REWARD_TASKS_PER_DAY;
        }
        return Math.max(0, REVIEW_EARLY_REWARD_TASKS_PER_DAY - cafeReviewEarlyPaid);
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
        long cash = cafeCashForCups(cups, learning);
        CafeAward award = addCafeReward("chapter", cash, cups);
        if (rushTriggeredByChapter) {
            List<String> events = new ArrayList<>(award.itemEvents());
            events.add("🔥 章制覇で満席ラッシュ突入！次の" + RUSH_DURATION_TASKS
                    + "問が×" + formatPercentAsMultiplier(currentRushMultiplierPercent()));
            return new CafeAward(award.cash(), award.cups(), award.baseCash(), List.copyOf(events));
        }
        return award;
    }

    private CafeAward rewardQuiz(String key, CafeLearningProgress learning) {
        if (!rewardedQuizzes.add(key)) {
            return CafeAward.NONE;
        }
        long taskCash = cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning);
        long baseTip = Math.max(saturatedMultiply(100L, cafeStores), applyPercent(taskCash, 2L));
        long cash = applyPercent(baseTip, 100L + cafeQuizTipPercent());
        return addCafeReward("quiz", cash, 0);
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
        long cost = cafeUpgradeCost(upgrade);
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
        long cost = cafeAutomationCost(automation);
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

        long ratePerMinute = cafePassiveCashPerMinute(learning);
        consumeReviewPassiveCredits(learning);
        long numerator = saturatedAdd(cafePassiveRemainder,
                saturatedMultiply(ratePerMinute, elapsedMillis));
        cafePassiveRemainder = numerator % 60_000L;
        long earned = takePassiveCash(numerator / 60_000L, learning);
        if (away) {
            cafeAwayAutoCash = saturatedAdd(cafeAwayAutoCash, earned);
            cafeAwayMillis += elapsedMillis;
            if (cafeAwayMillis >= AWAY_GUEST_INTERVAL_MILLIS) {
                cafeAwayMillis -= AWAY_GUEST_INTERVAL_MILLIS;
                long paid = sellToGuests(cafeStores, learning);
                if (paid > 0) {
                    cafeAwayGuests = saturatedAdd(cafeAwayGuests, cafeStores);
                    cafeAwayGuestCash = saturatedAdd(cafeAwayGuestCash, paid);
                    earned = saturatedAdd(earned, paid);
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
        long ratePerMinute = cafePassiveCashPerMinute(learning);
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
    private long sellToGuests(long guests, CafeLearningProgress learning) {
        long paid = takePassiveCash(saturatedMultiply(guests, cafeCashPerCup(learning)), learning);
        if (paid > 0) {
            cafeCups = saturatedAdd(cafeCups, guests);
        }
        return paid;
    }

    private long cafeCashPerCup(CafeLearningProgress learning) {
        long cups = cupsPerNetworkOrderWithUpgrades();
        return Math.max(1L, cafeCashForCups(cups, learning) / cups);
    }

    /** 学習以外の売上を、次の★までの枠に収まるぶんだけ受け取る。受け取った額を返す。 */
    private long takePassiveCash(long amount, CafeLearningProgress learning) {
        long remaining = Math.max(0L, cafePassiveCashCap(learning) - cafePassiveCashSinceTask);
        long earned = Math.min(remaining, amount);
        if (earned <= 0) {
            return 0L;
        }
        cafeCash = saturatedAdd(cafeCash, earned);
        cafeLifetimeCash = saturatedAdd(cafeLifetimeCash, earned);
        cafePassiveCashSinceTask = saturatedAdd(cafePassiveCashSinceTask, earned);
        saver.eventually();
        return earned;
    }

    private void consumeReviewPassiveCredits(CafeLearningProgress learning) {
        if (cafeReviewPassiveCredits <= 0) {
            return;
        }
        long oneTask = cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning);
        long refund = saturatedMultiply(oneTask, cafeReviewPassiveCredits);
        cafeReviewPassiveCredits = 0;
        cafePassiveCashSinceTask = Math.max(0L, cafePassiveCashSinceTask - refund);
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
            return new DecorResult(false, "同じ場所の1つ前の飾りを買うと選べます", null);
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
            return CafeCatalog.levelFor(learningRecord.clearedTaskCount()).level();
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
        long cost = nextCafeExpansionCost();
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
            return new InvestmentPurchaseResult(false, "大型プロジェクトは上限です", null);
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

    private CafeAward addCafeReward(String trigger, long cash, long cups) {
        return addCafeReward(trigger, cash, cups, null, false, false);
    }

    private CafeAward addCafeReward(String trigger, long cash, long cups, String taskKey,
                                    boolean cleanRecall, boolean justOvercame) {
        cafeRewardSequence = saturatedAdd(cafeRewardSequence, 1L);
        if (trigger.equals("task")) {
            cafeTaskRewardCount = saturatedAdd(cafeTaskRewardCount, 1L);
        }
        long baseCash = cash;
        long rewardedCash = cash;
        List<String> itemEvents = new ArrayList<>();
        int synergyTriggerCount = 0;

        // 1. ラッキーコイン（＋並列スレッド抽出炉の確率上昇＋黄金のラッキーコイン超大当たり昇格）
        CafeItem luckyCoin = ownedItemWithEffect("lucky_double");
        int luckyChance = effectiveLuckyChancePercent();
        if (luckyCoin != null && isLuckyHit(cafeRewardSequence, luckyChance)) {
            int times = luckyCoin.effectValue("lucky_double");
            rewardedCash = saturatedMultiply(rewardedCash, times);
            synergyTriggerCount++;
            CafeItem goldenLucky = ownedItemWithEffect("super_lucky");
            if (goldenLucky != null && isSuperLuckyHit(cafeRewardSequence)) {
                int superTimes = goldenLucky.effectValue("super_lucky");
                rewardedCash = saturatedMultiply(rewardedCash, superTimes);
                itemEvents.add("👑 " + goldenLucky.name()
                        + " 超大当たり！！ 獲得コイン×" + (times * superTimes));
            } else {
                itemEvents.add(luckyCoin.emoji() + " " + luckyCoin.name()
                        + "大当たり！ 獲得コイン×" + times);
            }
        }

        // 2. コンボスタンプ帳（5問ごと×5）
        CafeItem comboBook = ownedItemWithEffect("task_combo");
        if (trigger.equals("task") && comboBook != null
                && cafeTaskRewardCount % TASK_COMBO_INTERVAL == 0) {
            int times = comboBook.effectValue("task_combo");
            rewardedCash = saturatedMultiply(rewardedCash, times);
            synergyTriggerCount++;
            itemEvents.add(comboBook.emoji() + " " + comboBook.name()
                    + "完成！ " + TASK_COMBO_INTERVAL + "問目ボーナス×" + times);
        }

        // 3. 満席ラッシュベル（3問クリアごとに次の3問が×2.5〜×4.5）
        CafeItem rushBell = ownedItemWithEffect("rush_multiplier");
        if (trigger.equals("task") && rushBell != null) {
            if (cafeRushRemaining > 0) {
                int rushPercent = currentRushMultiplierPercent();
                rewardedCash = applyPercent(rewardedCash, rushPercent);
                cafeRushRemaining--;
                synergyTriggerCount++;
                itemEvents.add("🔥 満席ラッシュ発動！ 獲得コイン×"
                        + formatPercentAsMultiplier(rushPercent)
                        + (cafeRushRemaining > 0 ? "（残り" + cafeRushRemaining + "問）" : "（ラッシュ終了）"));
            } else {
                cafeRushCharge++;
                if (cafeRushCharge >= RUSH_TRIGGER_TASKS) {
                    cafeRushCharge = 0;
                    cafeRushRemaining = RUSH_DURATION_TASKS;
                    itemEvents.add("🔥 満席ラッシュ突入！次の" + RUSH_DURATION_TASKS
                            + "問が×" + formatPercentAsMultiplier(currentRushMultiplierPercent()));
                }
            }
        }

        Cleared clearedTask = taskKey == null ? null : learningRecord.cleared(taskKey);

        // 4. VIP招待状（8問に1回VIP客が来店）
        CafeItem vipCard = ownedItemWithEffect("vip_guest");
        if (trigger.equals("task") && vipCard != null
                && cafeTaskRewardCount % VIP_GUEST_INTERVAL == 0) {
            boolean noHint = clearedTask == null || clearedTask.hintsUsed() == 0;
            int vipPercent = noHint ? vipCard.effectValue("vip_guest") : 200;
            rewardedCash = applyPercent(rewardedCash, vipPercent);
            synergyTriggerCount++;
            itemEvents.add(noHint
                    ? "🎩 VIP客が大絶賛！ヒントなしクリア×" + formatPercentAsMultiplier(vipPercent)
                    : "🎩 VIP客が来店！特別チップ×" + formatPercentAsMultiplier(vipPercent));
        }

        // 5. 極上エスプレッソの雫（コンボ・ラッキー・ラッシュ・VIPの同時発動でさらに×3！）
        CafeItem espressoSynergy = ownedItemWithEffect("combo_synergy");
        if (espressoSynergy != null && synergyTriggerCount >= 2) {
            int times = espressoSynergy.effectValue("combo_synergy");
            rewardedCash = saturatedMultiply(rewardedCash, times);
            itemEvents.add("⚡ " + espressoSynergy.name()
                    + " 同時発動ボーナス（" + synergyTriggerCount + "つ同時）！ さらに×" + times);
        }

        // 6. 復習ブーストブレンド（復習→新規の黄金ループで×2）
        CafeItem reviewBoost = ownedItemWithEffect("review_next_boost");
        if (trigger.equals("task") && reviewBoost != null && cafeReviewBoostReady) {
            int boostPercent = reviewBoost.effectValue("review_next_boost");
            rewardedCash = applyPercent(rewardedCash, boostPercent);
            cafeReviewBoostReady = false;
            itemEvents.add("☕ " + reviewBoost.name()
                    + "発動！復習の成果で×" + formatPercentAsMultiplier(boostPercent));
        }

        // 7. 思い出しのマドレーヌ（復習一発正解×2）
        CafeItem madeleine = ownedItemWithEffect("review_recall_double");
        if (trigger.equals("review") && cleanRecall && madeleine != null) {
            int times = madeleine.effectValue("review_recall_double");
            rewardedCash = saturatedMultiply(rewardedCash, times);
            itemEvents.add(madeleine.emoji() + " " + madeleine.name()
                    + "で一発で思い出せた×" + times);
        }

        // 8. 一発仕上げのタンパー（ヒントなし・1回提出で+50%）
        CafeItem tamper = ownedItemWithEffect("first_try_percent");
        if (trigger.equals("task") && tamper != null && clearedTask != null
                && clearedTask.hintsUsed() == 0 && clearedTask.attempts() <= 1) {
            int percent = tamper.effectValue("first_try_percent");
            rewardedCash = applyPercent(rewardedCash, 100L + percent);
            itemEvents.add(tamper.emoji() + " " + tamper.name() + "で一発クリア+" + percent + "%");
        }

        // 9. 粘りのドリッパー（失敗した問題を別の日に失敗なしで解いたとき×2。1問につき1回）
        CafeItem dripper = ownedItemWithEffect("overcome_double");
        if (justOvercame && dripper != null) {
            int times = dripper.effectValue("overcome_double");
            rewardedCash = saturatedMultiply(rewardedCash, times);
            itemEvents.add(dripper.emoji() + " " + dripper.name()
                    + "でつまずきを克服！ 獲得コイン×" + times);
        }

        // 10. ひらめきメガホン（クイズ×25）
        CafeItem quizMegaphone = ownedItemWithEffect("quiz_multiplier");
        if (trigger.equals("quiz") && quizMegaphone != null) {
            int times = quizMegaphone.effectValue("quiz_multiplier");
            rewardedCash = saturatedMultiply(rewardedCash, times);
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
        }

        // 12. 編制覇レリック（全報酬乗算）
        CafeItem part1 = ownedItemWithEffect("part_reward_percent");
        if (part1 != null) {
            rewardedCash = applyPercent(rewardedCash, 100L + part1.effectValue("part_reward_percent"));
        }
        CafeItem part7 = ownedItemWithEffect("part_reward_percent_2");
        if (part7 != null) {
            rewardedCash = applyPercent(rewardedCash, 100L + part7.effectValue("part_reward_percent_2"));
        }
        CafeItem part8 = ownedItemWithEffect("part_reward_percent_3");
        if (part8 != null) {
            rewardedCash = applyPercent(rewardedCash, 100L + part8.effectValue("part_reward_percent_3"));
        }

        // 13. 生涯学習トロフィー（所持スペシャルアイテム1個につき+6%）
        CafeItem lifelongTrophy = ownedItemWithEffect("item_count_bonus");
        if (lifelongTrophy != null) {
            long totalBonus = (long) cafeItems.size() * lifelongTrophy.effectValue("item_count_bonus");
            rewardedCash = applyPercent(rewardedCash, 100L + totalBonus);
            itemEvents.add(lifelongTrophy.emoji() + " " + lifelongTrophy.name()
                    + "で全報酬+" + totalBonus + "%（" + cafeItems.size() + "個所持）");
        }

        // 14. 終盤大型プロジェクトの記念ボーナス
        if (cafeInvestmentLevel > 0) {
            rewardedCash = applyPercent(rewardedCash,
                    100L + cafeInvestmentBonusPercent(cafeInvestmentLevel));
        }

        long lifetimeBefore = cafeLifetimeCash;
        cafeCash = saturatedAdd(cafeCash, rewardedCash);
        cafeLifetimeCash = saturatedAdd(cafeLifetimeCash, rewardedCash);
        cafeCups = saturatedAdd(cafeCups, cups);

        // 累計売上の桁突破マイルストーンをお祝い
        for (CafeCatalog.CashMilestone milestone : CafeCatalog.CASH_MILESTONES) {
            if (lifetimeBefore < milestone.threshold() && cafeLifetimeCash >= milestone.threshold()) {
                itemEvents.add("🎉 累計売上 " + milestone.label() + "突破！");
            }
        }

        saver.soon();
        return new CafeAward(rewardedCash, cups, baseCash, List.copyOf(itemEvents));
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
        if (totalTaskCount <= 0 || currentCurriculumClearedTasks < totalTaskCount) {
            return 0;
        }
        int added = 0;
        for (CafeItem item : CafeCatalog.ITEMS) {
            if (!item.byAchievement()
                    && currentCurriculumClearedTasks >= item.unlockStars()
                    && cafeItems.add(item.id())) {
                added++;
            }
        }
        if (added > 0) {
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
        changed |= award("flawless_25",
                learningRecord.bestFlawlessRun() >= FLAWLESS_ITEM_RUN
                        || cafeMasteryTaskRun.size() >= FLAWLESS_ITEM_RUN);
        return changed;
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

    private static boolean isSuperLuckyHit(long sequence) {
        long value = sequence ^ ((long) "golden_lucky_coin".hashCode() << 32);
        return isLuckyValue(value, 25);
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
        long base = CafeCatalog.levelFor(learningRecord.clearedTaskCount()).cupsPerOrder()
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

    private long cafeCashForCups(long cups, CafeLearningProgress learning) {
        long baseCash = saturatedMultiply(cups, CUP_PRICE);
        long cashWithEquipment = applyPercent(baseCash, 100L + cafeSalesBonusPercent());
        long cashWithSynergy = applyBasisPoints(cashWithEquipment, synergyMultiplierBasisPoints());
        long cashWithBrand = applyBasisPoints(cashWithSynergy, cafeBrandMultiplierBasisPoints(learning));
        return applyPercent(cashWithBrand, 100L + cafeComfortPercent());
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
                Math.min(tasks, BRAND_COMPOUND_MAX_TASKS)) - 1.0));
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
                saturatedMultiply(Math.min(tasks, BRAND_COMPOUND_MAX_TASKS), mult)) - 1.0));
        long linear = saturatedMultiply(effective, REVIEW_BRAND_LINEAR_BP);
        return saturatedAdd(compound, linear);
    }

    private int currentCafeStoreLimit() {
        int limit = 1;
        int stars = learningRecord.clearedTaskCount();
        for (int i = 0; i < STORE_UNLOCK_STARS.length; i++) {
            if (stars >= STORE_UNLOCK_STARS[i]) {
                limit = STORE_LIMITS[i];
            }
        }
        return limit;
    }

    private int currentCafeInvestmentAvailableLevel() {
        int starsPastStart = learningRecord.clearedTaskCount() - ENDGAME_INVESTMENT_START_STARS;
        return starsPastStart <= 0 ? 0 : starsPastStart / ENDGAME_INVESTMENT_STAR_INTERVAL;
    }

    private boolean cafeInvestmentVisible() {
        return cafeInvestmentLevel > 0
                || learningRecord.clearedTaskCount() >= ENDGAME_INVESTMENT_START_STARS
                        + ENDGAME_INVESTMENT_STAR_INTERVAL;
    }

    private CafeInvestment nextCafeInvestment() {
        int level = cafeInvestmentLevel + 1;
        int requiredStars = ENDGAME_INVESTMENT_START_STARS
                + level * ENDGAME_INVESTMENT_STAR_INTERVAL;
        return new CafeInvestment(
                level,
                cafeInvestmentName(level),
                cafeInvestmentEmoji(level),
                cafeInvestmentDescription(level),
                requiredStars,
                cafeInvestmentCost(level));
    }

    private static long cafeInvestmentCost(int level) {
        long cost = ENDGAME_INVESTMENT_BASE_COST;
        for (int i = 1; i < Math.min(level, ENDGAME_INVESTMENT_FULL_LEVELS); i++) {
            cost = saturatedMultiply(cost, ENDGAME_INVESTMENT_STEP_NUMERATOR)
                    / ENDGAME_INVESTMENT_STEP_DENOMINATOR;
        }
        return cost;
    }

    /** その段を完了したときに増える、全報酬の割合。 */
    private static int cafeInvestmentLevelBonusPercent(int level) {
        return level <= ENDGAME_INVESTMENT_FULL_LEVELS
                ? ENDGAME_INVESTMENT_BONUS_PERCENT_PER_LEVEL
                : ENDGAME_INVESTMENT_LATE_BONUS_PERCENT_PER_LEVEL;
    }

    /** その段まで完了したときの、全報酬の割合の合計。 */
    private static int cafeInvestmentBonusPercent(int level) {
        int full = Math.min(level, ENDGAME_INVESTMENT_FULL_LEVELS);
        return full * ENDGAME_INVESTMENT_BONUS_PERCENT_PER_LEVEL
                + (level - full) * ENDGAME_INVESTMENT_LATE_BONUS_PERCENT_PER_LEVEL;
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
        String bonus = "（完了するとすべての報酬が +" + cafeInvestmentLevelBonusPercent(level) + "%）";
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
        value.put("availableLevel", currentCafeInvestmentAvailableLevel());
        value.put("rewardEffect", true);
        value.put("bonusPercentPerLevel", cafeInvestmentLevelBonusPercent(investment.level()));
        return value;
    }

    private Integer nextCafeStoreUnlockStars() {
        for (int i = 0; i < STORE_LIMITS.length; i++) {
            if (STORE_LIMITS[i] > cafeStores && learningRecord.clearedTaskCount() < STORE_UNLOCK_STARS[i]) {
                return STORE_UNLOCK_STARS[i];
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
     * 序盤は1〜2章で2店舗目へ手が届き、終盤は数百兆〜数千兆の大きな使い道になる。
     */
    private long nextCafeExpansionCost() {
        long baseCost;
        if (cafeStores == 1) {
            baseCost = 18_000L;
        } else if (cafeStores == 2) {
            baseCost = 85_000L;
        } else if (cafeStores == 3) {
            baseCost = 280_000L;
        } else if (cafeStores == 4) {
            baseCost = 750_000L;
        } else {
            double scaled = 1_200.0 * Math.pow(cafeStores, 4.15);
            baseCost = scaled >= Long.MAX_VALUE ? Long.MAX_VALUE : Math.round(scaled);
        }
        CafeItem map = ownedItemWithEffect("expansion_discount");
        return map == null
                ? baseCost
                : discountedCost(baseCost, map.effectValue("expansion_discount"));
    }

    private long cafeUpgradeCost(CafeUpgrade upgrade) {
        return discountedCost(upgrade.cost(), equipmentDiscountPercent());
    }

    private long cafeAutomationCost(CafeAutomation automation) {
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

    private long cafePassiveCashPerMinute(CafeLearningProgress learning) {
        CafeAutomation automation = currentCafeAutomation();
        if (automation == null) {
            return 0;
        }
        long taskCash = cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning);
        return Math.max(1L, applyBasisPoints(taskCash, automation.rateBasisPointsPerMinute()));
    }

    private long cafePassiveCashCap(CafeLearningProgress learning) {
        long taskCash = cafeCashForCups(cupsPerNetworkOrderWithUpgrades(), learning);
        return applyBasisPoints(taskCash, PASSIVE_CASH_CAP_BASIS_POINTS);
    }

    private void resetCafePassiveClock() {
        if (cafePassiveSessionId != null) {
            cafePassiveLastTickNanos = System.nanoTime();
            cafePassiveRemainder = 0;
        }
    }

    private static long discountedCost(long cost, int discountPercent) {
        return Math.max(1L, applyPercent(cost, 100L - discountPercent));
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

    private static long applyBasisPoints(long value, long basisPoints) {
        // 大きな値（京クラス）でも中間積が long を溢れないよう、商と余りに分けて掛ける
        if (value <= 0 || basisPoints <= 0) {
            return 0L;
        }
        long q = value / 10_000L;
        long r = value % 10_000L;
        long high = saturatedMultiply(q, basisPoints);
        long low = saturatedMultiply(r, basisPoints) / 10_000L;
        return saturatedAdd(high, low);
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
