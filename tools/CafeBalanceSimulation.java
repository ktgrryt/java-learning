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
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 全教材を順番に初回クリアし、買える経営要素を購入していく経済回帰テスト。
 *
 * <p>v40 大刷新にあわせ、全8編（672★〜）の最後までインフレと成長が途切れないこと、
 * 16段の設備・自動営業・2,048店舗・25種のスペシャルアイテム・終盤大型プロジェクトへ
 * すべて到達できること、そして教育上の不変条件（放置・復習が新規学習を追い越さない）を検証する。</p>
 */
public final class CafeBalanceSimulation {

    private static final long STANDARD_LUCKY_UNLOCK_SEED = 77_777L;
    private static final long UNLUCKY_UNLOCK_SEED = 47L;

    private static final Set<Integer> MILESTONES = Set.of(
            1, 20, 50, 100, 170, 240, 267, 320, 392, 424, 480, 529, 572, 612, 654);

    /** 復習1問の報酬上限（素の金額どうしで初回クリアの96%以下）。 */
    private static final long REVIEW_REWARD_CEILING_PERCENT = 96;

    /** 序盤ペースの検査に使う★の範囲。最初の2章が収まる長さにする。 */
    private static final int EARLY_TRACE_STARS = 60;

    private record Candidate(String kind, String id, long cost) {
    }

    private enum Strategy {
        CHEAPEST,
        PRICIEST,
        RUSH_CUPS,
        RUSH_SALES,
        /** 飾りを1つも買わない。飾りに得があり、それでいて必須ではないことを確かめる */
        NO_DECOR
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
            long[] decorByStar) {

        long lifetime() {
            return number(cafe.get("lifetimeCash"));
        }

        /**
         * 到達できるスペシャルアイテム数（全25種）。
         * 復習なし・1日完走（plain）では復習専用の3種（思い出しのマドレーヌ／復習ブーストブレンド／復習ノート）以外の22種。
         * 復習あり・7日連続（reviewer）では全25種。
         */
        int expectedItems() {
            return reviewMode ? 25 : 22;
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
        verifyDecorPacing(plain);
        // ラッキーコインの判定は rewardSequence のハッシュに依存するため、確認クイズの増減で終盤の当たり位置が
        // ずれると投資率が 28〜65% 程度揺れる。全要素完走後も十分な余剰（30%以上）が残ることを上限 70% で見る。
        require(plain.spendPercent() >= 20.0 && plain.spendPercent() <= 70.0,
                "復習なしの投資率が目標20〜70%を外れています: " + plain.spendPercent() + "%");
        require(number(plain.cafe().get("reviewBrandBasisPoints")) == 0,
                "復習していないのにブランド倍率へ復習ぶんが乗っています");
        require(number(plain.cafe().get("equipmentDiscountPercent")) == 20,
                "マイスター工具箱の設備費20%OFFが効いていません");
        require(plain.lifetime() < Long.MAX_VALUE / 2,
                "plain の生涯売上が long 上限に近すぎます: " + plain.lifetime());

        // 天井（30回で確定）があるため、どんなシードでもラッキーコイン込みで全到達できる
        Outcome unlucky = simulate(
                curriculum, "unlucky", false, 0, false, UNLUCKY_UNLOCK_SEED);
        verifyContentReachable(curriculum, unlucky);
        require(unlucky.spendPercent() >= 20.0 && unlucky.spendPercent() <= 70.0,
                "別シード時の投資率が目標20〜70%を外れています: " + unlucky.spendPercent() + "%");

        Outcome reviewer = simulate(
                curriculum, "reviewer", true, 7, false, STANDARD_LUCKY_UNLOCK_SEED);
        verifyContentReachable(curriculum, reviewer);
        verifyLearningStaysAhead(reviewer);
        verifyDecorPacing(reviewer);
        require(reviewer.spendPercent() <= 60.0,
                "復習ありの投資率が上限60%を超えています: " + reviewer.spendPercent() + "%");
        require(reviewer.spendPercent() >= 8.0,
                "復習ありでコインが余りすぎています（投資率 " + reviewer.spendPercent() + "%）");
        require(reviewer.lifetime() > plain.lifetime(),
                "復習しても生涯売上が増えていません");
        require(reviewer.lifetime() < (Long.MAX_VALUE / 4) * 3,
                "reviewer の生涯売上が long 上限に近すぎます: " + reviewer.lifetime());
        verifyReviewStaysBehindFirstClear(reviewer);
        require(number(reviewer.cafe().get("reviewBonusPercent"))
                        == number(plain.cafe().get("reviewBonusPercent")),
                "復習手当系統は買い方で決まるので、両シナリオで同じRankまで買えるはず");

        verifyNoDominantStrategy(curriculum, plain);

        System.out.printf("%nplain    spend=%.2f%% lifetime=%,d nextOrder=%,d brand=x%.2f (review +%.2f) synergy=x%.2f%n",
                plain.spendPercent(), plain.lifetime(),
                number(plain.cafe().get("nextOrderCash")),
                number(plain.cafe().get("brandMultiplierBasisPoints")) / 10_000.0,
                number(plain.cafe().get("reviewBrandBasisPoints")) / 10_000.0,
                number(plain.cafe().get("synergyMultiplierBasisPoints")) / 10_000.0);
        System.out.printf("reviewer spend=%.2f%% lifetime=%,d nextOrder=%,d brand=x%.2f (review +%.2f) synergy=x%.2f%n",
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
        System.out.println("BALANCE OK: 16段構成・25種アイテム・系統覚醒・複利ブランド・全8編通しのインフレ成長と教育原則を確認しました");
    }

    private static Outcome simulate(
            Curriculum curriculum, String label, boolean review, int streakDays,
            boolean printRows, long luckyUnlockSeed) throws Exception {
        return simulate(curriculum, label, review, streakDays, printRows,
                Strategy.CHEAPEST, luckyUnlockSeed);
    }

    private static Outcome simulate(
            Curriculum curriculum, String label, boolean review, int streakDays,
            boolean printRows, Strategy strategy)
            throws Exception {
        return simulate(curriculum, label, review, streakDays, printRows,
                strategy, STANDARD_LUCKY_UNLOCK_SEED);
    }

    private static Outcome simulate(
            Curriculum curriculum, String label, boolean review, int streakDays,
            boolean printRows, Strategy strategy, long luckyUnlockSeed)
            throws Exception {
        Path tempDir = Files.createTempDirectory("java-cafe-balance-");
        Path progressFile = tempDir.resolve("progress.json");
        try {
            seedProgress(progressFile, streakDays, luckyUnlockSeed);
            ProgressStore progress = new ProgressStore(progressFile);
            List<Integer> earlyFacilities = new ArrayList<>();
            long[] decorByStar = new long[curriculum.totalTaskCount() + 1];

            if (printRows) {
                System.out.println("star\tchapters\tcash\tlifetime\tnextTask\tstores"
                        + "\tupgrades\tauto\titems\tdecor\tinv\tsyn");
            }
            for (Chapter chapter : curriculum.chapters()) {
                for (Lesson lesson : chapter.lessons()) {
                    for (Task task : lesson.tasks()) {
                        if (!task.required()) continue;
                        String key = Lesson.taskKey(lesson.id(), task.id());
                        progress.recordMasterySubmission(key, true);
                        progress.markCleared(key);
                        ProgressStore.CafeLearningProgress learning = learning(curriculum, progress);
                        progress.rewardTask(learning, key);
                        if (review) {
                            reviewTask(progress, learning, key);
                        }
                        if (curriculum.isChapterCleared(chapter, progress.clearedIds())) {
                            progress.noteChapterAchievements(chapterTaskKeys(chapter));
                            progress.rewardChapter(
                                    chapter.id(), learning, curriculum.taskCount(chapter));
                        }
                        buyAllAffordable(progress, learning(curriculum, progress), strategy);
                        decorByStar[progress.clearedIds().size()] =
                                ownedDecor(cafe(progress, learning(curriculum, progress)));
                        if (earlyFacilities.size() < EARLY_TRACE_STARS) {
                            earlyFacilities.add(facilityCount(
                                    cafe(progress, learning(curriculum, progress))));
                        }
                        if (printRows && isMilestone(
                                progress.clearedIds().size(), curriculum.totalTaskCount())) {
                            printRow(progress, learning(curriculum, progress));
                        }
                    }
                    for (int i = 0; i < lesson.quizzes().size(); i++) {
                        int answer = lesson.quizzes().get(i).answer();
                        progress.recordQuiz(
                                lesson.id(), i, answer, true, learning(curriculum, progress));
                        if (review) {
                            progress.recordQuiz(
                                    lesson.id(), i, answer, true, learning(curriculum, progress));
                        }
                        buyAllAffordable(progress, learning(curriculum, progress), strategy);
                    }

                    if (lesson.concept()) {
                        String key = lesson.conceptKey();
                        progress.markCleared(key);
                        ProgressStore.CafeLearningProgress learning = learning(curriculum, progress);
                        progress.rewardTask(learning, key);
                        if (curriculum.isChapterCleared(chapter, progress.clearedIds())) {
                            progress.noteChapterAchievements(chapterTaskKeys(chapter));
                            progress.rewardChapter(
                                    chapter.id(), learning, curriculum.taskCount(chapter));
                        }
                        buyAllAffordable(progress, learning(curriculum, progress), strategy);
                        decorByStar[progress.clearedIds().size()] =
                                ownedDecor(cafe(progress, learning(curriculum, progress)));
                        if (earlyFacilities.size() < EARLY_TRACE_STARS) {
                            earlyFacilities.add(facilityCount(
                                    cafe(progress, learning(curriculum, progress))));
                        }
                        if (printRows && isMilestone(
                                progress.clearedIds().size(), curriculum.totalTaskCount())) {
                            printRow(progress, learning(curriculum, progress));
                        }
                    }
                }
            }

            Map<String, Object> cafe = cafe(progress, learning(curriculum, progress));
            long lifetime = number(cafe.get("lifetimeCash"));
            long cash = number(cafe.get("cash"));
            double spendPercent = lifetime == 0 ? 0 : (lifetime - cash) * 100.0 / lifetime;
            int expectedInvestments =
                    Math.max(0, (curriculum.totalTaskCount() - 580) / 15);
            System.out.printf("FINAL[%s] spend=%,d (%.2f%%) cash=%,d lifetime=%,d%n",
                    label, lifetime - cash, spendPercent, cash, lifetime);
            progress.flushNow();
            return new Outcome(label, cafe, spendPercent,
                    progress.clearedIds().size(), expectedInvestments, review && streakDays >= 3,
                    List.copyOf(earlyFacilities), decorByStar);
        } finally {
            Files.deleteIfExists(progressFile);
            Files.deleteIfExists(tempDir);
        }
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
    private static void seedProgress(Path progressFile, int days, long luckyUnlockSeed)
            throws Exception {
        StringBuilder dates = new StringBuilder();
        LocalDate first = LearningDay.today().minusDays(days - 1L);
        for (int i = 0; i < days; i++) {
            dates.append(i == 0 ? "\"" : ",\"").append(first.plusDays(i)).append("\"");
        }
        Files.writeString(progressFile,
                "{\"clearDates\":[" + dates + "],\"cafe\":{" +
                        "\"economyVersion\":41,\"luckyCoinUnlockSeed\":"
                        + luckyUnlockSeed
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
            long cash = number(cafe.get("cash"));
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
                if (!bool(item.get("owned")) && number(item.get("cost")) <= cash) {
                    candidates.add(new Candidate("item", String.valueOf(item.get("id")),
                            number(item.get("cost"))));
                }
            }
            if (cafe.get("expansionCost") instanceof Number n && n.longValue() <= cash) {
                candidates.add(new Candidate("expansion", "", n.longValue()));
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
                    .max(Comparator.comparingLong(Candidate::cost))
                    .orElse(null);
            if (track != null) {
                return track;
            }
        }
        Comparator<Candidate> byCost = Comparator.comparingLong(Candidate::cost);
        return strategy == Strategy.PRICIEST
                ? candidates.stream().max(byCost).orElse(null)
                : candidates.stream().min(byCost).orElse(null);
    }

    private static final Map<String, String> TRACK_OF = new java.util.HashMap<>();

    private static void collectPurchases(
            List<Candidate> result, List<Map<String, Object>> entries, String kind, long cash) {
        for (Map<String, Object> entry : entries) {
            long cost = number(entry.get("cost"));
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
        System.out.printf("%d\t%d\t%,d\t%,d\t%,d\t%d\t%d\t%d\t%d\t%d\t%d\tx%.2f%n",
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

    /** 飾りは序盤・中盤・終盤のどこでも買える物が残っていて、最後には全部そろう。 */
    private static void verifyDecorPacing(Outcome outcome) {
        String at = "[" + outcome.label() + "] ";
        Map<String, Object> cafe = outcome.cafe();
        int total = list(cafe.get("decor")).size();
        require(ownedDecor(cafe) == total, at + "飾りを全部は買えません (" + ownedDecor(cafe) + "/" + total + ")");
        require(number(cafe.get("comfortPercent")) == total * number(cafe.get("comfortPercentPerDecor")),
                at + "居心地が、持っている飾りの数と合いません");
        long[] seen = outcome.decorByStar();
        int stars = seen.length - 1;
        require(seen[stars / 10] >= 1, at + "序盤（1割まで）に飾りが1つも買えません");
        for (int part = 1; part < 6; part++) {
            require(seen[stars * (part + 1) / 6] > seen[stars * part / 6],
                    at + "飾りの楽しみが途切れます（★" + stars * part / 6 + "〜" + stars * (part + 1) / 6 + "で1つも増えない）");
        }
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

    private static void verifyLearningStaysAhead(Outcome outcome) {
        Map<String, Object> cafe = outcome.cafe();
        String at = "[" + outcome.label() + "] ";
        long taskCash = number(cafe.get("nextOrderCash"));
        require(number(cafe.get("passiveCashPerMinute")) <= taskCash / 20L,
                at + "自動売上が学習1回分の5%/分を超えています");
        require(number(cafe.get("passiveCashCap")) <= taskCash * 5L,
                at + "次の★までの自動売上が学習5回分を超えています");
        require(number(cafe.get("bonusPercent")) == number(cafe.get("salesBonusPercent")),
                at + "販売戦略以外のボーナスが全報酬へ掛かっています");
    }

    private static void verifyReviewStaysBehindFirstClear(Outcome outcome) {
        Map<String, Object> cafe = outcome.cafe();
        long reviewedTasks = number(cafe.get("reviewedTasks"));
        long masteredTasks = number(cafe.get("masteredChapterTasks"));
        require(reviewedTasks > 0, "[reviewer] 復習が1問も数えられていません");
        long reviewBrand = number(cafe.get("reviewBrandBasisPoints"));
        long totalBrand = number(cafe.get("brandMultiplierBasisPoints"));
        long firstClearBrand = totalBrand - 10_000L - reviewBrand;
        long reviewPerTask = reviewBrand / reviewedTasks;
        long firstClearPerTask = firstClearBrand / Math.max(1L, masteredTasks);
        require(reviewPerTask < firstClearPerTask,
                "[reviewer] 復習1問のブランド成長(" + reviewPerTask + ")が初回クリア("
                        + firstClearPerTask + ")以上です");
        long share = number(cafe.get("reviewRewardPercent"))
                * (100 + number(cafe.get("reviewBonusPercent"))) / 100;
        require(share > 0, "[reviewer] 復習報酬が0%です");
        require(share <= REVIEW_REWARD_CEILING_PERCENT,
                "[reviewer] 復習1問の報酬が初回クリアの" + share + "%まで来ています（上限"
                        + REVIEW_REWARD_CEILING_PERCENT + "%）");
    }

    private static void verifyNoDominantStrategy(Curriculum curriculum, Outcome baseline)
            throws Exception {
        System.out.println();
        for (Strategy strategy : new Strategy[] {
                Strategy.PRICIEST, Strategy.RUSH_CUPS, Strategy.RUSH_SALES }) {
            Outcome o = simulate(curriculum, "plain/" + strategy, false, 0, false, strategy);
            double ratio = o.lifetime() * 1.0 / baseline.lifetime();
            System.out.printf("  買い方 %-12s lifetime=%,d (安い順の %.2f倍) spend=%.2f%%%n",
                    strategy, o.lifetime(), ratio, o.spendPercent());
            verifyContentReachable(curriculum, o);
            verifyLearningStaysAhead(o);
            require(ratio <= 2.0,
                    "買い方 " + strategy + " が安い順の2.0倍を超えて得です（" + ratio + "倍）");
            require(ratio >= 0.25,
                    "買い方 " + strategy + " が安い順の2.5割を下回ります（" + ratio + "倍）");
        }

        // 飾りは「あるとうれしい」もの。買えば得で、買わなくても最後まで遊べる
        // （購入順の違いで終盤のラッキーコイン当たり位置がずれるため、上限には 1.8倍まで揺らぎを許す）
        Outcome bare = simulate(curriculum, "plain/NO_DECOR", false, 0, false, Strategy.NO_DECOR);
        double gain = baseline.lifetime() * 1.0 / bare.lifetime();
        System.out.printf("  飾りを買わない      lifetime=%,d spend=%.2f%% → 飾りをそろえると %.2f倍%n",
                bare.lifetime(), bare.spendPercent(), gain);
        verifyContentReachable(curriculum, bare);
        require(gain >= 1.15, "飾りを買っても得になりません（" + gain + "倍）");
        require(gain <= 1.8, "飾りが必須になっています（" + gain + "倍）");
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

    private static long number(Object value) {
        return value instanceof Number n ? n.longValue() : 0L;
    }

    private static boolean bool(Object value) {
        return value instanceof Boolean b && b;
    }
}
