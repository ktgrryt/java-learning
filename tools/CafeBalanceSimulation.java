import jq.content.Chapter;
import jq.content.ContentLoader;
import jq.content.Curriculum;
import jq.content.CurriculumPart;
import jq.content.Lesson;
import jq.content.Task;
import jq.progress.LearningDay;
import jq.progress.ProgressStore;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.ToDoubleFunction;
import java.util.stream.IntStream;

/**
 * 全教材を順番に初回クリアし、買える経営要素を購入していく経済回帰テスト。
 *
 * <p>v40 大刷新にあわせ、全8編の最後までインフレと成長が途切れないこと、
 * 16段の設備・自動営業・2,048店舗・29種のスペシャルアイテム・終盤大型プロジェクトへ
 * すべて到達できること、そして教育上の不変条件（放置・復習が新規学習を追い越さない）を検証する。</p>
 */
public final class CafeBalanceSimulation {

    private static final long STANDARD_LUCKY_UNLOCK_SEED = 77_777L;
    private static final long UNLUCKY_UNLOCK_SEED = 47L;

    /**
     * 金額の判定に使う、ラッキーコインの当たり方の数。
     *
     * <p>当たる回は「何回目の報酬か」で決まるので、クイズが1問増えるだけで以降の当たりが全部ずれる。
     * 終盤の大きな報酬に超大当たり（×15）が乗るかどうかで、投資率は15〜90%まで動く。1通りだけを見ると
     * 価格も報酬も変えていないのに落ちたり通ったりするので、始まりの回数をずらして試し、中央の値で見る。</p>
     */
    private static final int DRAWS = 45;
    private static final long DRAW_STEP = 1_000L;
    /** 次の店の着工を試す、当たり方の数。 */
    private static final int FRONTIER_DRAWS = 15;

    private static final Set<Integer> MILESTONES = Set.of(
            1, 20, 50, 100, 170, 240, 267, 320, 392, 424, 480, 529, 572, 612, 654);

    /** 復習1問の報酬上限（素の金額どうしで初回クリアの96%以下）。 */
    private static final long REVIEW_REWARD_CEILING_PERCENT = 96;

    /** 序盤ペースの検査に使う★の範囲。最初の2章が収まる長さにする。 */
    private static final int EARLY_TRACE_STARS = 60;

    private record Candidate(String kind, String id, double cost) {
    }

    private enum Strategy {
        CHEAPEST,
        PRICIEST,
        RUSH_CUPS,
        RUSH_SALES,
        /** 飾りを1つも買わない。飾りに得があり、それでいて必須ではないことを確かめる */
        NO_DECOR,
        /** 運のアイテム（大当たり・連鎖・VIP客と、それで育つ物）を買わない。進め方の差だけを、運の差と混ぜずに比べる */
        NO_LUCK
    }

    /** カフェの運のアイテム。{@link Strategy#NO_LUCK} では買わない。 */
    private static final Set<String> LUCK_ITEMS = Set.of(
            "lucky_coin", "golden_lucky_coin", "vip_guest_card", "gossip_pigeon", "crescendo_podium");

    /**
     * コインのために学習を後回しにする進め方。
     *
     * <p>chapters 章ぶんを続けて進め、そのあいだ各章の最後の1問（tasks）かクイズ（quizzes）を残しておき、
     * まとめて片づける。{@link #ALL} なら最後まで残す。</p>
     */
    private record Hold(String label, boolean tasks, boolean quizzes, int chapters) {
        static final int ALL = Integer.MAX_VALUE;
        static final Hold NONE = new Hold("普通に進める", false, false, 1);
    }

    private static final List<Hold> HOLDS = List.of(
            new Hold("章の最後の1問を3章ぶんためる", true, false, 3),
            new Hold("章の最後の1問を10章ぶんためる", true, false, 10),
            new Hold("章の最後の1問を全部残す", true, false, Hold.ALL),
            new Hold("クイズを3章ぶんためる", false, true, 3),
            new Hold("クイズを10章ぶんためる", false, true, 10),
            new Hold("クイズを全部残す", false, true, Hold.ALL),
            new Hold("両方を3章ぶんためる", true, true, 3),
            new Hold("両方を全部残す", true, true, Hold.ALL));

    /** 自動売上の試算で、1問にかける分。 */
    private static final int MINUTES_PER_TASK = 8;

    /** 残しておいて得をしてよい上限。切り上げや買う順のずれで、わずかに動くぶんだけを許す。 */
    private static final double HOLD_GAIN_LIMIT = 1.03;

    /** 1手ぶん。key が null なら、そのレッスンのクイズ（概念レッスンのクイズは★と一緒に解く）。 */
    private record Step(Chapter chapter, Lesson lesson, String key) {
    }

    private record Outcome(
            String label,
            Map<String, Object> cafe,
            double spendPercent,
            int clearedTasks,
            int investments,
            boolean reviewMode,
            List<Integer> earlyFacilities,
            /** ★の数 → そのとき持っていた飾りの数 */
            long[] decorByStar,
            /** ★の数 → それまでに買った物の数（設備・アイテム・飾り・出店・終盤プロジェクト） */
            long[] boughtByStar,
            /** 1回の報酬でいちばん大きかった倍率（基本の額に対して） */
            double biggestTimes,
            /** 1問に {@link #MINUTES_PER_TASK} 分かけたときの、自動売上の合計 */
            double autoSales) {

        double lifetime() {
            return number(cafe.get("lifetimeCash"));
        }

        /**
         * 完走した時点で買えるスペシャルアイテム数（全問制覇で自動で届く「感謝の手紙」を除く28種）。
         * 復習なし・1日完走（plain）では復習専用の3種（思い出しのマドレーヌ／復習ブーストブレンド／復習ノート）以外の25種。
         * 復習あり・7日連続（reviewer）では28種すべて。
         */
        int expectedItems() {
            return reviewMode ? 28 : 25;
        }
    }

    private CafeBalanceSimulation() {
    }

    public static void main(String[] args) throws Exception {
        Path project = Path.of(args.length > 0 ? args[0] : ".").toAbsolutePath().normalize();
        Curriculum curriculum = new ContentLoader(project.resolve("content")).load();

        Outcome plain = simulate(
                curriculum, "plain", false, 0, true, STANDARD_LUCKY_UNLOCK_SEED);
        verifyContentReachable(curriculum, plain);
        verifyLearningStaysAhead(plain);
        verifyEarlyPacing(curriculum, plain);
        List<Outcome> plains = draws(curriculum, false, Strategy.CHEAPEST, STANDARD_LUCKY_UNLOCK_SEED);
        // どんな当たり方でも、店も品も最後まで買い切れる
        for (Outcome o : plains) {
            verifyContentReachable(curriculum, o);
        }
        verifyDecorPacing(plains);
        verifyQuietStretch(plains);
        verifyAutomationPaysOff(plains);
        double plainSpend = printSpread("plain", plains);
        require(plainSpend >= 20.0 && plainSpend <= 60.0,
                "復習なしの投資率（中央の値）が目標20〜60%を外れています: " + plainSpend + "%");
        require(number(plain.cafe().get("reviewBrandBasisPoints")) == 0,
                "復習していないのにブランド倍率へ復習ぶんが乗っています");
        require(number(plain.cafe().get("equipmentDiscountPercent")) == 20,
                "マイスター工具箱の設備費20%OFFが効いていません");

        // 天井（30回で確定）があるため、どんなシードでもラッキーコイン込みで全到達できる。
        // 解放の早い遅いは完走時の金額に響かないので、投資率は上の plain で見れば足りる
        Outcome unlucky = simulate(
                curriculum, "unlucky", false, 0, false, UNLUCKY_UNLOCK_SEED);
        verifyContentReachable(curriculum, unlucky);
        Outcome reviewer = simulate(
                curriculum, "reviewer", true, 7, false, STANDARD_LUCKY_UNLOCK_SEED);
        verifyContentReachable(curriculum, reviewer);
        verifyLearningStaysAhead(reviewer);
        List<Outcome> reviewers = draws(curriculum, true, Strategy.CHEAPEST, STANDARD_LUCKY_UNLOCK_SEED);
        verifyDecorPacing(reviewers);
        verifyQuietStretch(reviewers);
        double reviewerSpend = printSpread("reviewer", reviewers);
        require(reviewerSpend <= 60.0,
                "復習ありの投資率（中央の値）が上限60%を超えています: " + reviewerSpend + "%");
        require(reviewerSpend >= 8.0,
                "復習ありでコインが余りすぎています（投資率の中央の値 " + reviewerSpend + "%）");
        require(median(reviewers, Outcome::lifetime) > median(plains, Outcome::lifetime),
                "復習しても生涯売上が増えていません");
        verifyReviewStaysBehindFirstClear(reviewer);
        require(number(reviewer.cafe().get("reviewBonusPercent"))
                        == number(plain.cafe().get("reviewBonusPercent")),
                "復習手当系統は買い方で決まるので、両シナリオで同じRankまで買えるはず");

        verifyNoDominantStrategy(curriculum, plains);
        verifyHoldingBackNeverPays(curriculum);
        verifyJackpots(plains);

        System.out.printf("%n（ここから下は当たり方1通り目の値）%nplain    spend=%.2f%% lifetime=%,.0f nextOrder=%,.0f brand=x%.2f (review +%.2f) synergy=x%.2f%n",
                plain.spendPercent(), plain.lifetime(),
                number(plain.cafe().get("nextOrderCash")),
                number(plain.cafe().get("brandMultiplierBasisPoints")) / 10_000.0,
                number(plain.cafe().get("reviewBrandBasisPoints")) / 10_000.0,
                number(plain.cafe().get("synergyMultiplierBasisPoints")) / 10_000.0);
        System.out.printf("reviewer spend=%.2f%% lifetime=%,.0f nextOrder=%,.0f brand=x%.2f (review +%.2f) synergy=x%.2f%n",
                reviewer.spendPercent(), reviewer.lifetime(),
                number(reviewer.cafe().get("nextOrderCash")),
                number(reviewer.cafe().get("brandMultiplierBasisPoints")) / 10_000.0,
                number(reviewer.cafe().get("reviewBrandBasisPoints")) / 10_000.0,
                number(reviewer.cafe().get("synergyMultiplierBasisPoints")) / 10_000.0);
        System.out.printf("序盤ペース 設備数: ★2=%d ★6=%d 1章=%d 2章=%d%n",
                facilitiesAt(plain.earlyFacilities(), 2),
                facilitiesAt(plain.earlyFacilities(), 6),
                facilitiesAt(plain.earlyFacilities(),
                        curriculum.taskCount(curriculum.chapters().get(0))),
                facilitiesAt(plain.earlyFacilities(),
                        curriculum.taskCount(curriculum.chapters().get(0))
                                + curriculum.taskCount(curriculum.chapters().get(1))));
        System.out.println("BALANCE OK: 16段構成・29種アイテム・系統覚醒・複利ブランド・全8編通しのインフレ成長と教育原則を確認しました");
    }

    /** 当たり方だけを変えて、同じ進み方を {@link #DRAWS} 通り試す。 */
    private static List<Outcome> draws(
            Curriculum curriculum, boolean review, Strategy strategy, long luckyUnlockSeed) {
        return IntStream.range(0, DRAWS).parallel().mapToObj(i -> {
            try {
                return simulate(curriculum, (review ? "reviewer/" : "plain/") + strategy + "#" + i,
                        review, review ? 7 : 0, false, strategy, Hold.NONE, luckyUnlockSeed, i * DRAW_STEP);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }).toList();
    }

    private static double median(List<Outcome> outcomes, ToDoubleFunction<Outcome> value) {
        return outcomes.stream().mapToDouble(value).sorted().toArray()[outcomes.size() / 2];
    }

    /** 同じ当たり方どうしで生涯売上を比べた、倍率の中央の値。 */
    private static double medianRatio(List<Outcome> outcomes, List<Outcome> baseline) {
        double[] ratios = IntStream.range(0, outcomes.size())
                .mapToDouble(i -> outcomes.get(i).lifetime() * 1.0 / baseline.get(i).lifetime())
                .toArray();
        Arrays.sort(ratios);
        return ratios[ratios.length / 2];
    }

    private static double printSpread(String label, List<Outcome> outcomes) {
        double[] spends = outcomes.stream().mapToDouble(Outcome::spendPercent).sorted().toArray();
        double middle = median(outcomes, Outcome::spendPercent);
        System.out.printf("投資率[%s] 中央 %.2f%%（%d通り: 最小 %.2f%% 〜 最大 %.2f%%） 生涯売上の中央 %,.0f%n",
                label, middle, spends.length, spends[0], spends[spends.length - 1],
                median(outcomes, Outcome::lifetime));
        return middle;
    }

    private static Outcome simulate(
            Curriculum curriculum, String label, boolean review, int streakDays,
            boolean printRows, long luckyUnlockSeed) throws Exception {
        return simulate(curriculum, label, review, streakDays, printRows,
                Strategy.CHEAPEST, Hold.NONE, luckyUnlockSeed, 0L);
    }

    private static Outcome simulate(
            Curriculum curriculum, String label, boolean review, int streakDays,
            boolean printRows, Strategy strategy, Hold hold, long luckyUnlockSeed, long rewardSequence)
            throws Exception {
        Path tempDir = Files.createTempDirectory("java-cafe-balance-");
        Path progressFile = tempDir.resolve("progress.json");
        try {
            seedProgress(progressFile, streakDays, luckyUnlockSeed, rewardSequence);
            ProgressStore progress = new ProgressStore(progressFile);
            List<Integer> earlyFacilities = new ArrayList<>();
            long[] decorByStar = new long[curriculum.totalTaskCount() + 1];
            long[] boughtByStar = new long[curriculum.totalTaskCount() + 1];

            if (printRows) {
                System.out.println("star\tchapters\tcash\tlifetime\tnextTask\tstores"
                        + "\tupgrades\tauto\titems\tdecor\tinv\tsyn");
            }
            double biggest = 1.0;
            double autoSales = 0;
            // ★が増えたときだけ変わる。数えるのが重いので、1手に1回だけ計算する
            ProgressStore.CafeLearningProgress learning = learning(curriculum, progress);
            for (Step step : steps(curriculum, hold)) {
                Chapter chapter = step.chapter();
                Lesson lesson = step.lesson();
                if (step.key() == null || Lesson.isConceptKey(step.key())) {
                    for (int i = 0; i < lesson.quizzes().size(); i++) {
                        int answer = lesson.quizzes().get(i).answer();
                        biggest = Math.max(biggest, times(progress.recordQuiz(
                                lesson.id(), i, answer, true, learning)));
                        buyAllAffordable(progress, learning, strategy);
                    }
                    if (step.key() == null) {
                        continue;
                    }
                }
                String key = step.key();
                boolean concept = Lesson.isConceptKey(key);
                if (!concept) {
                    progress.recordMasterySubmission(key, true);
                }
                progress.markCleared(key);
                learning = learning(curriculum, progress);
                biggest = Math.max(biggest, times(progress.rewardTask(learning, key)));
                if (review && !concept) {
                    reviewTask(progress, learning, key);
                }
                if (curriculum.isChapterCleared(chapter, progress.clearedIds())) {
                    progress.noteChapterAchievements(chapterTaskKeys(chapter));
                    biggest = Math.max(biggest, times(progress.rewardChapter(
                            chapter.id(), learning, curriculum.taskCount(chapter))));
                }
                buyAllAffordable(progress, learning, strategy);
                int stars = progress.clearedIds().size();
                Map<String, Object> now = cafe(progress, learning);
                decorByStar[stars] = ownedDecor(now);
                boughtByStar[stars] = facilityCount(now) + list(now.get("ownedItems")).size()
                        + ownedDecor(now) + (long) number(now.get("storeCount"))
                        + (long) number(now.get("investmentLevel"));
                autoSales += Math.min(number(now.get("passiveCashCap")),
                        number(now.get("passiveCashPerMinute")) * MINUTES_PER_TASK);
                if (earlyFacilities.size() < EARLY_TRACE_STARS) {
                    earlyFacilities.add(facilityCount(now));
                }
                if (printRows && isMilestone(stars, curriculum.totalTaskCount())) {
                    printRow(progress, learning);
                }
            }

            Map<String, Object> cafe = cafe(progress, learning);
            double lifetime = number(cafe.get("lifetimeCash"));
            double cash = number(cafe.get("cash"));
            double spendPercent = lifetime == 0 ? 0 : (lifetime - cash) * 100.0 / lifetime;
            int expectedInvestments =
                    Math.max(0, (curriculum.totalTaskCount() - 630) / 15);
            if (label.indexOf('#') < 0) System.out.printf("FINAL[%s] spend=%,.0f (%.2f%%) cash=%,.0f lifetime=%,.0f%n",
                    label, lifetime - cash, spendPercent, cash, lifetime);
            progress.flushNow();
            if (label.equals("plain")) {
                verifyFrontierReachable(curriculum, progressFile, learning);
            }
            return new Outcome(label, cafe, spendPercent,
                    progress.clearedIds().size(), expectedInvestments, review && streakDays >= 3,
                    List.copyOf(earlyFacilities), decorByStar, boughtByStar, biggest, autoSales);
        } finally {
            Files.deleteIfExists(progressFile);
            Files.deleteIfExists(tempDir);
        }
    }

    private static double times(ProgressStore.CafeAward award) {
        return award.baseCash() <= 0 ? 0 : award.cash() / award.baseCash();
    }

    /** 教材の順（hold があれば、残した物を後ろへ回した順）に並べた手。 */
    private static List<Step> steps(Curriculum curriculum, Hold hold) {
        List<Step> steps = new ArrayList<>();
        List<Step> held = new ArrayList<>();
        int count = 0;
        for (Chapter chapter : curriculum.chapters()) {
            List<Step> own = new ArrayList<>();
            for (Lesson lesson : chapter.lessons()) {
                for (Task task : lesson.tasks()) {
                    own.add(new Step(chapter, lesson, Lesson.taskKey(lesson.id(), task.id())));
                }
                if (lesson.concept()) {
                    own.add(new Step(chapter, lesson, lesson.conceptKey()));
                } else if (!lesson.quizzes().isEmpty()) {
                    own.add(new Step(chapter, lesson, null));
                }
            }
            if (hold.tasks()) {
                Step last = own.stream().filter(step -> step.key() != null)
                        .reduce((first, second) -> second).orElseThrow();
                own.remove(last);
                held.add(last);
            }
            if (hold.quizzes()) {
                own.stream().filter(step -> step.key() == null).forEach(held::add);
                own.removeIf(step -> step.key() == null);
            }
            steps.addAll(own);
            if (++count % hold.chapters() == 0) {
                steps.addAll(held);
                held.clear();
            }
        }
        steps.addAll(held);
        return steps;
    }

    private static void reviewTask(ProgressStore progress,
                                   ProgressStore.CafeLearningProgress learning, String key) {
        for (int i = 0; i < 3; i++) {
            progress.recordMasterySubmission(key, false);
        }
        ProgressStore.ReviewOutcome outcome = progress.recordMasterySubmission(key, true, true);
        require(!outcome.duePassed(),
                "クリアした当日の復習で期限ぶんが払われています: " + key);
        require(outcome.earlyPassed(),
                "クリアした当日の復習が「早めの復習」に数えられていません: " + key);
        progress.rewardReview(learning, key, true);
        require(progress.rewardEarlyReview(learning, key, true).cash() == 0,
                "同じ問題へ期限ぶんと早めぶんの両方が払われています: " + key);
    }

    /** 粘りのドリッパーの条件は日をまたぐので、1日で走り切るこの計算では起きない。達成した形で始める。 */
    private static void seedProgress(
            Path progressFile, int days, long luckyUnlockSeed, long rewardSequence)
            throws Exception {
        StringBuilder dates = new StringBuilder();
        LocalDate first = LearningDay.today().minusDays(days - 1L);
        for (int i = 0; i < days; i++) {
            dates.append(i == 0 ? "\"" : ",\"").append(first.plusDays(i)).append("\"");
        }
        Files.writeString(progressFile,
                "{\"clearDates\":[" + dates + "],\"cafe\":{" +
                        "\"economyVersion\":41,\"luckyCoinUnlockSeed\":"
                        + luckyUnlockSeed + ",\"rewardSequence\":" + rewardSequence
                        + ",\"overcomeTasks\":[\"past#1\",\"past#2\",\"past#3\"]}}",
                StandardCharsets.UTF_8);
    }

    private static List<String> chapterTaskKeys(Chapter chapter) {
        List<String> keys = new ArrayList<>();
        for (Lesson lesson : chapter.lessons()) {
            keys.addAll(lesson.taskKeys());
        }
        return keys;
    }

    private static ProgressStore.CafeLearningProgress learning(
            Curriculum curriculum, ProgressStore progress) {
        Set<String> cleared = progress.clearedIds();
        int chapters = 0;
        int masteredTasks = 0;
        for (Chapter chapter : curriculum.chapters()) {
            if (curriculum.isChapterCleared(chapter, cleared)) {
                chapters++;
                masteredTasks += curriculum.taskCount(chapter);
            }
        }
        Set<String> clearedParts = new LinkedHashSet<>();
        for (CurriculumPart part : curriculum.parts()) {
            if (!part.chapters().isEmpty()
                    && part.chapters().stream().allMatch(ch -> curriculum.isChapterCleared(ch, cleared))) {
                clearedParts.add(part.id());
            }
        }
        return new ProgressStore.CafeLearningProgress(chapters, masteredTasks, clearedParts);
    }

    private static void buyAllAffordable(
            ProgressStore progress,
            ProgressStore.CafeLearningProgress learning,
            Strategy strategy) {
        for (int guard = 0; guard < 250; guard++) {
            Map<String, Object> cafe = cafe(progress, learning);
            double cash = number(cafe.get("cash"));
            List<Candidate> candidates = new ArrayList<>();
            collectPurchases(candidates, list(cafe.get("upgrades")), "upgrade", cash);
            collectPurchases(candidates, list(cafe.get("automation")), "automation", cash);
            for (Map<String, Object> decor : list(cafe.get("decor"))) {
                if (strategy != Strategy.NO_DECOR
                        && bool(decor.get("revealed"))
                        && !bool(decor.get("owned")) && number(decor.get("cost")) <= cash) {
                    candidates.add(new Candidate("decor", String.valueOf(decor.get("id")),
                            number(decor.get("cost"))));
                }
            }
            for (Map<String, Object> item : list(cafe.get("items"))) {
                if (strategy == Strategy.NO_LUCK && LUCK_ITEMS.contains(String.valueOf(item.get("id")))) {
                    continue;
                }
                if (!bool(item.get("owned")) && number(item.get("cost")) <= cash) {
                    candidates.add(new Candidate("item", String.valueOf(item.get("id")),
                            number(item.get("cost"))));
                }
            }
            if (cafe.get("expansionCost") instanceof Number n && n.doubleValue() <= cash) {
                candidates.add(new Candidate("expansion", "", n.doubleValue()));
            }
            Map<String, Object> investment = map(cafe.get("endgameInvestment"));
            if (bool(investment.get("available")) && number(investment.get("cost")) <= cash) {
                candidates.add(new Candidate("investment", "", number(investment.get("cost"))));
            }
            Candidate next = pick(candidates, strategy);
            if (next == null) {
                return;
            }
            switch (next.kind()) {
                case "upgrade" -> progress.purchaseCafeUpgrade(next.id());
                case "automation" -> progress.purchaseCafeAutomation(next.id());
                case "item" -> progress.purchaseCafeItem(next.id());
                case "decor" -> progress.purchaseCafeDecor(next.id());
                case "expansion" -> progress.expandCafeNetwork();
                case "investment" -> progress.purchaseCafeInvestment();
                default -> throw new IllegalStateException(next.kind());
            }
        }
        throw new IllegalStateException("購入ループが収束しません");
    }

    private static Candidate pick(List<Candidate> candidates, Strategy strategy) {
        if (candidates.isEmpty()) {
            return null;
        }
        String preferred = switch (strategy) {
            case RUSH_CUPS -> "cups";
            case RUSH_SALES -> "sales";
            default -> null;
        };
        if (preferred != null) {
            Candidate track = candidates.stream()
                    .filter(c -> c.kind().equals("upgrade") && TRACK_OF.get(c.id()) != null
                            && TRACK_OF.get(c.id()).equals(preferred))
                    .max(Comparator.comparingDouble(Candidate::cost))
                    .orElse(null);
            if (track != null) {
                return track;
            }
        }
        Comparator<Candidate> byCost = Comparator.comparingDouble(Candidate::cost);
        return strategy == Strategy.PRICIEST
                ? candidates.stream().max(byCost).orElse(null)
                : candidates.stream().min(byCost).orElse(null);
    }

    private static final Map<String, String> TRACK_OF = new java.util.HashMap<>();

    private static void collectPurchases(
            List<Candidate> result, List<Map<String, Object>> entries, String kind, double cash) {
        for (Map<String, Object> entry : entries) {
            double cost = number(entry.get("cost"));
            if (entry.get("effectType") instanceof String type) {
                TRACK_OF.put(String.valueOf(entry.get("id")), type);
            }
            if (bool(entry.get("available")) && !bool(entry.get("owned")) && cost <= cash) {
                result.add(new Candidate(kind, String.valueOf(entry.get("id")), cost));
            }
        }
    }

    private static void printRow(
            ProgressStore progress, ProgressStore.CafeLearningProgress learning) {
        Map<String, Object> cafe = cafe(progress, learning);
        System.out.printf("%d\t%d\t%,.0f\t%,.0f\t%,.0f\t%.0f\t%d\t%d\t%d\t%d\t%.0f\tx%.2f%n",
                progress.clearedIds().size(), learning.clearedChapters(),
                number(cafe.get("cash")), number(cafe.get("lifetimeCash")),
                number(cafe.get("nextOrderCash")), number(cafe.get("storeCount")),
                list(cafe.get("ownedUpgrades")).size(), list(cafe.get("ownedAutomation")).size(),
                list(cafe.get("ownedItems")).size(), ownedDecor(cafe), number(cafe.get("investmentLevel")),
                number(cafe.get("synergyMultiplierBasisPoints")) / 10_000.0);
    }

    private static long ownedDecor(Map<String, Object> cafe) {
        return list(cafe.get("decor")).stream().filter(d -> bool(d.get("owned"))).count();
    }

    private static boolean isMilestone(int stars, int totalStars) {
        return MILESTONES.contains(stars) || stars == totalStars;
    }

    private static void verifyContentReachable(Curriculum curriculum, Outcome outcome) {
        Map<String, Object> cafe = outcome.cafe();
        String at = "[" + outcome.label() + "] ";
        require(outcome.clearedTasks() == curriculum.totalTaskCount(),
                at + "全問題を完走できていません");
        require(number(cafe.get("level")) == 16, at + "最終カフェレベル16へ到達できません");
        require(number(cafe.get("storeCount")) == number(cafe.get("maxStores")),
                at + "最大店舗数へ到達できません (" + cafe.get("storeCount") + "/" + cafe.get("maxStores") + ")");
        require(list(cafe.get("ownedUpgrades")).size() == 80,
                at + "通常設備80個を全購入できません (" + list(cafe.get("ownedUpgrades")).size() + "/80)");
        require(list(cafe.get("ownedAutomation")).size() == 16,
                at + "自動営業設備16個を全購入できません (" + list(cafe.get("ownedAutomation")).size() + "/16)");
        require(number(cafe.get("investmentLevel")) == outcome.investments(),
                at + "終盤大型プロジェクトを全て完了できません ("
                        + cafe.get("investmentLevel") + "/" + outcome.investments() + ")");
        require(list(cafe.get("ownedItems")).size() == outcome.expectedItems(),
                at + "到達可能なスペシャルアイテム" + outcome.expectedItems() + "個を全購入できません ("
                        + list(cafe.get("ownedItems")).size() + "/" + outcome.expectedItems() + ")");
    }

    /**
     * 飾りは序盤・中盤・終盤のどこでも買える物が残っていて、どの当たり方でも最後には全部そろう。
     *
     * <p>そろう速さは、ほかの金額と同じく全部の当たり方の中央で見る。1通りだけを見ると、大きな連鎖が
     * 早めに来たかどうかで結果が変わる。</p>
     */
    private static void verifyDecorPacing(List<Outcome> outcomes) {
        String at = "[" + outcomes.get(0).label() + "] ";
        for (Outcome outcome : outcomes) {
            Map<String, Object> cafe = outcome.cafe();
            // 全問制覇のあとに選べるようになる飾りは、ここでは数えない（verifyFrontierReachable で見る）
            int total = (int) list(cafe.get("decor")).stream().filter(d -> !bool(d.get("afterAll"))).count();
            require(ownedDecor(cafe) == total, at + "飾りを全部は買えません (" + ownedDecor(cafe) + "/" + total + ")");
            require(number(cafe.get("comfortPercent")) == total * number(cafe.get("comfortPercentPerDecor")),
                    at + "居心地が、持っている飾りの数と合いません");
        }
        int stars = outcomes.get(0).decorByStar().length - 1;
        long[] seen = new long[7];
        for (int part = 0; part <= 6; part++) {
            int star = stars * part / 6;
            seen[part] = (long) median(outcomes, outcome -> outcome.decorByStar()[star]);
        }
        System.out.println("  " + at + "飾りの数（6分の1ごと、中央）: " + Arrays.toString(seen));
        require(median(outcomes, outcome -> outcome.decorByStar()[stars / 10]) >= 1,
                at + "序盤（1割まで）に飾りが1つも買えません");
        for (int part = 1; part < 6; part++) {
            require(seen[part + 1] > seen[part],
                    at + "飾りの楽しみが途切れます（★" + stars * part / 6 + "〜" + stars * (part + 1) / 6 + "で1つも増えない）");
        }
    }

    /** 何も買えないまま学習が続く、いちばん長い区間（問題数）。全部の当たり方の中央で見る。 */
    private static void verifyQuietStretch(List<Outcome> outcomes) {
        int[][] runs = outcomes.stream().map(outcome -> quietStretch(outcome.boughtByStar()))
                .sorted(java.util.Comparator.comparingInt(run -> run[1] - run[0])).toArray(int[][]::new);
        int[] middle = runs[runs.length / 2];
        int[] worst = runs[runs.length - 1];
        System.out.printf("  [%s] 何も買えない、いちばん長い区間: 中央 %d問（★%d〜%d） 最長 %d問（★%d〜%d）%n",
                outcomes.get(0).label(), middle[1] - middle[0], middle[0], middle[1],
                worst[1] - worst[0], worst[0], worst[1]);
        require(middle[1] - middle[0] <= 30, "買い物の楽しみが途切れます（中央で " + (middle[1] - middle[0]) + "問）");
    }

    private static int[] quietStretch(long[] bought) {
        int[] longest = {0, 0};
        int from = 0;
        for (int star = 1; star < bought.length; star++) {
            if (bought[star] != bought[from]) {
                from = star;
            } else if (star - from > longest[1] - longest[0]) {
                longest = new int[] {from, star};
            }
        }
        return longest;
    }

    /**
     * 全問制覇したときにコインを使い切っていた人でも、復習だけで次の店を開ける。
     *
     * <p>いちばん届きにくい形で数える: 残高は0、期限の来た復習は1問も無く、早めの復習の枠も使い切っている。
     * それでも感謝の手紙のコインだけで着工でき、違う問題の正解で開店する。</p>
     */
    private static void verifyFrontierReachable(Curriculum curriculum, Path finished,
                                                ProgressStore.CafeLearningProgress learning) throws Exception {
        String json = Files.readString(finished);
        String broke = json.replaceFirst("\"cash\":[0-9.Ee+]+", "\"cash\":0");
        require(!broke.equals(json), "残高を0にできません");
        // 復習の大当たりで早く届く人もいるので、当たり方を変えて中央で見る。遅いほうは、いちばん遅い人で見る
        int[] started = new int[FRONTIER_DRAWS];
        int[] opened = new int[FRONTIER_DRAWS];
        for (int i = 0; i < FRONTIER_DRAWS; i++) {
            String lucky = broke.replaceFirst("\"rewardSequence\":[0-9]+", "\"rewardSequence\":" + (i + 1) * DRAW_STEP);
            require(!lucky.equals(broke), "当たり方を変えられません");
            Path file = Files.createTempFile("java-cafe-frontier-", ".json");
            try {
                Files.writeString(file, lucky);
                ProgressStore progress = new ProgressStore(file);
                progress.ensureCafeCompletionCatchUp(curriculum.totalTaskCount(), curriculum.totalTaskCount());
                int answers = 0;
                for (String key : progress.clearedIds()) {
                    if (started[i] == 0 && progress.startCafeFrontier().started()) {
                        started[i] = answers;
                    }
                    if (number(cafe(progress, learning).get("level")) > 16) {
                        break;
                    }
                    progress.rewardEarlyReview(learning, key, true);
                    answers++;
                }
                require(number(cafe(progress, learning).get("level")) == 17,
                        "残高0の人は、ひと回りの復習では次の店を開けません");
                opened[i] = answers;
            } finally {
                Files.deleteIfExists(file);
            }
        }
        Arrays.sort(started);
        Arrays.sort(opened);
        int middle = started[FRONTIER_DRAWS / 2];
        int slowest = opened[FRONTIER_DRAWS - 1];
        System.out.printf("  残高0から復習だけで（%d通り）: 着工まで中央%d問（%d〜%d問）、次の店の開店まで中央%d問（最長%d問）%n",
                FRONTIER_DRAWS, middle, started[0], started[FRONTIER_DRAWS - 1],
                opened[FRONTIER_DRAWS / 2], slowest);
        require(middle >= 20, "次の店の着工が早すぎます（中央 " + middle + "問）");
        require(slowest <= 250, "残高0の人が次の店を開くまでに、" + slowest + "問もかかります（上限250問）");
    }

    private static void verifyEarlyPacing(Curriculum curriculum, Outcome outcome) {
        List<Integer> owned = outcome.earlyFacilities();
        String at = "[" + outcome.label() + "] ";
        require(owned.size() >= EARLY_TRACE_STARS,
                at + "序盤ペースを見るには★" + EARLY_TRACE_STARS + "分の教材が必要です");
        require(facilitiesAt(owned, 2) == 0,
                at + "★2（1節）で設備が買えてしまいます（" + facilitiesAt(owned, 2) + "個）");
        require(facilitiesAt(owned, 6) >= 1,
                at + "★6（3節）でも設備が1つも買えません");

        int firstChapter = curriculum.taskCount(curriculum.chapters().get(0));
        int secondChapter = firstChapter + curriculum.taskCount(curriculum.chapters().get(1));
        require(secondChapter <= EARLY_TRACE_STARS,
                at + "最初の2章が★" + EARLY_TRACE_STARS + "に収まりません");
        int afterFirst = facilitiesAt(owned, firstChapter);
        int afterSecond = facilitiesAt(owned, secondChapter);
        require(afterFirst >= 2 && afterFirst <= 5,
                at + "1章クリア時点の設備が2〜5個から外れています: " + afterFirst + "個");
        require(afterSecond >= 5 && afterSecond <= 11,
                at + "2章クリア時点の設備が5〜11個から外れています: " + afterSecond + "個");
    }

    private static int facilitiesAt(List<Integer> earlyFacilities, int star) {
        return earlyFacilities.get(star - 1);
    }

    private static int facilityCount(Map<String, Object> cafe) {
        return list(cafe.get("ownedUpgrades")).size() + list(cafe.get("ownedAutomation")).size();
    }

    /**
     * 自動営業の設備は、完走までに全体で元が取れる。それでいて、コインのほとんどは学習で稼ぐ。
     * 値段は同じRankの設備の幅に収める（1種類だけ安すぎたり高すぎたりしない）。
     */
    private static void verifyAutomationPaysOff(List<Outcome> outcomes) {
        Map<String, Object> cafe = outcomes.get(0).cafe();
        double cost = 0;
        for (Map<String, Object> each : list(cafe.get("automation"))) {
            double price = number(each.get("baseCost"));
            cost += price;
            double[] others = list(cafe.get("upgrades")).stream()
                    .filter(u -> number(u.get("tier")) == number(each.get("tier")))
                    .mapToDouble(u -> number(u.get("baseCost"))).sorted().toArray();
            require(price > others[0] * 1.4 && price <= others[others.length - 1] * 1.4,
                    "自動営業のRank" + each.get("tier") + "の値段が、同じRankの設備から浮いています");
        }
        double spent = cost;
        double back = median(outcomes, outcome -> outcome.autoSales() / spent);
        double share = median(outcomes, outcome -> outcome.autoSales() * 100.0 / outcome.lifetime());
        System.out.printf("自動営業: 設備の総額の%.2f倍を完走までに回収 · 生涯売上の%.2f%%（中央・1問%d分）%n",
                back, share, MINUTES_PER_TASK);
        require(back >= 1.1, "自動営業の設備の元が、完走までに取れません（中央 " + back + "倍）");
        require(share <= 5.0, "自動売上が生涯売上の5%を超えています（中央 " + share + "%）");
    }

    private static void verifyLearningStaysAhead(Outcome outcome) {
        Map<String, Object> cafe = outcome.cafe();
        String at = "[" + outcome.label() + "] ";
        double taskCash = number(cafe.get("usualTaskCash"));
        require(number(cafe.get("passiveCashPerMinute")) <= taskCash * 0.12 * (1 + 1e-9),
                at + "自動売上が、ふだんの1問の12%/分を超えています");
        require(number(cafe.get("passiveCashCap")) <= taskCash * 5 * (1 + 1e-9),
                at + "次の★までの自動売上が学習5回分を超えています");
        require(number(cafe.get("bonusPercent")) == number(cafe.get("salesBonusPercent")),
                at + "販売戦略以外のボーナスが全報酬へ掛かっています");
    }

    private static void verifyReviewStaysBehindFirstClear(Outcome outcome) {
        Map<String, Object> cafe = outcome.cafe();
        long reviewedTasks = (long) number(cafe.get("reviewedTasks"));
        long masteredTasks = (long) number(cafe.get("masteredChapterTasks"));
        require(reviewedTasks > 0, "[reviewer] 復習が1問も数えられていません");
        long reviewBrand = (long) number(cafe.get("reviewBrandBasisPoints"));
        long totalBrand = (long) number(cafe.get("brandMultiplierBasisPoints"));
        long firstClearBrand = totalBrand - 10_000L - reviewBrand;
        long reviewPerTask = reviewBrand / reviewedTasks;
        long firstClearPerTask = firstClearBrand / Math.max(1L, masteredTasks);
        require(reviewPerTask < firstClearPerTask,
                "[reviewer] 復習1問のブランド成長(" + reviewPerTask + ")が初回クリア("
                        + firstClearPerTask + ")以上です");
        long share = (long) number(cafe.get("reviewRewardPercent"))
                * (100 + (long) number(cafe.get("reviewBonusPercent"))) / 100;
        require(share > 0, "[reviewer] 復習報酬が0%です");
        require(share <= REVIEW_REWARD_CEILING_PERCENT,
                "[reviewer] 復習1問の報酬が初回クリアの" + share + "%まで来ています（上限"
                        + REVIEW_REWARD_CEILING_PERCENT + "%）");
    }

    private static boolean reachesEverything(Curriculum curriculum, Outcome outcome) {
        try {
            verifyContentReachable(curriculum, outcome);
            return true;
        } catch (IllegalStateException e) {
            return false;
        }
    }

    private static void verifyNoDominantStrategy(Curriculum curriculum, List<Outcome> baseline)
            throws Exception {
        System.out.println();
        for (Strategy strategy : new Strategy[] {
                Strategy.PRICIEST, Strategy.RUSH_CUPS, Strategy.RUSH_SALES }) {
            List<Outcome> tries = draws(curriculum, false, strategy, STANDARD_LUCKY_UNLOCK_SEED);
            double ratio = medianRatio(tries, baseline);
            System.out.printf("  買い方 %-12s lifetime=%,.0f (安い順の %.2f倍) spend=%.2f%%%n",
                    strategy, median(tries, Outcome::lifetime), ratio,
                    median(tries, Outcome::spendPercent));
            for (Outcome o : tries) {
                verifyContentReachable(curriculum, o);
                verifyLearningStaysAhead(o);
            }
            require(ratio <= 2.0,
                    "買い方 " + strategy + " が安い順の2.0倍を超えて得です（" + ratio + "倍）");
            require(ratio >= 0.25,
                    "買い方 " + strategy + " が安い順の2.5割を下回ります（" + ratio + "倍）");
        }

        // 飾りは「あるとうれしい」もの。買えば得で、買わなくても最後まで遊べる
        List<Outcome> bare = draws(curriculum, false, Strategy.NO_DECOR, STANDARD_LUCKY_UNLOCK_SEED);
        double gain = medianRatio(baseline, bare);
        System.out.printf("  飾りを買わない      lifetime=%,.0f spend=%.2f%% → 飾りをそろえると %.2f倍%n",
                median(bare, Outcome::lifetime), median(bare, Outcome::spendPercent), gain);
        // 飾り無しで運も悪いと、完走した時点では最後の1〜2品が残ることがある（そのあとの復習で買える）
        long complete = bare.stream().filter(o -> reachesEverything(curriculum, o)).count();
        System.out.printf("  飾りを買わずに、完走した時点で全部買い切れる: %d/%d通り%n", complete, DRAWS);
        require(complete * 4 >= DRAWS * 3L,
                "飾りを買わないと、買い切れない人が多すぎます（買い切れたのは " + complete + "/" + DRAWS + "通り）");
        require(gain >= 1.15, "飾りを買っても得になりません（" + gain + "倍）");
        require(gain <= 1.6, "飾りが必須になっています（" + gain + "倍）");
    }

    /**
     * 章の最後の1問やクイズを残しておいても、得にならない。
     *
     * <p>カフェは学習のおまけなので、コインのために解く順番を変えたくなる作りにはしない
     * （2027-01-01・利用者の方針）。章ボーナスやクイズ、運の要素を触ると、気づかないうちに崩れやすい。</p>
     */
    private static void verifyHoldingBackNeverPays(Curriculum curriculum) throws Exception {
        System.out.println();
        double usual = simulate(curriculum, "hold#0", false, 0, false, Strategy.NO_LUCK,
                Hold.NONE, STANDARD_LUCKY_UNLOCK_SEED, 0L).lifetime();
        List<Outcome> held = HOLDS.parallelStream().map(hold -> {
            try {
                return simulate(curriculum, "hold#" + hold.label(), false, 0, false, Strategy.NO_LUCK,
                        hold, STANDARD_LUCKY_UNLOCK_SEED, 0L);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }).toList();
        for (int i = 0; i < HOLDS.size(); i++) {
            double ratio = held.get(i).lifetime() / usual;
            System.out.printf("  残しておく: %s → 普通に進めた人の %.2f倍%n", HOLDS.get(i).label(), ratio);
            require(ratio <= HOLD_GAIN_LIMIT, "「" + HOLDS.get(i).label() + "」ほうが得です（" + ratio
                    + "倍）。学習の順番を変えるほど得をする作りになっています");
        }
    }

    /** 大当たりの連鎖は、全員の平均が定まる範囲に収め、それでも驚く数字が出る。 */
    private static void verifyJackpots(List<Outcome> outcomes) {
        double chain = number(outcomes.get(0).cafe().get("luckyChainPercent")) / 100.0;
        require(chain > 0 && chain * 3 < 1, "連鎖の確率×倍率が1以上です（平均が定まりません）: " + chain * 3);
        double[] best = outcomes.stream().mapToDouble(Outcome::biggestTimes).sorted().toArray();
        System.out.printf("  1回の報酬の最高倍率: 中央 ×%,.0f（最小 ×%,.0f 〜 最大 ×%,.0f）%n",
                best[best.length / 2], best[0], best[best.length - 1]);
        require(best[best.length / 2] >= 1_000, "驚くような大当たりが、ふつうの人に1度も来ません");
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new IllegalStateException("BALANCE FAILED: " + message);
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> cafe(
            ProgressStore progress, ProgressStore.CafeLearningProgress learning) {
        Map<String, Object> root = (Map<String, Object>) progress.toClientJson(learning);
        return (Map<String, Object>) root.get("cafe");
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Object value) {
        return value instanceof List<?> list ? (List<Map<String, Object>>) (List<?>) list : List.of();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return value instanceof Map<?, ?> map ? (Map<String, Object>) map : Map.of();
    }

    private static double number(Object value) {
        return value instanceof Number n ? n.doubleValue() : 0.0;
    }

    private static boolean bool(Object value) {
        return value instanceof Boolean b && b;
    }
}
