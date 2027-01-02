import jq.progress.LearningDay;
import jq.progress.ProgressStore;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * スペシャルアイテム30種（達成型・天井付き抽選・節目型8種・全8編制覇レリック）の解放条件と
 * 新メカニクス（満席ラッシュ・VIP客・連鎖・復習ブースト・同時発動ボーナス・1枚1効果）を確かめる。
 */
public final class AchievementCheck {

    private static final ProgressStore.CafeLearningProgress ZERO =
            new ProgressStore.CafeLearningProgress(0, 0);

    private static final Set<String> ALL_PARTS = Set.of(
            "java-se", "advanced-java", "practical-java", "jakarta-ee",
            "professional-java", "production-java", "sdlc", "business-capstone");

    private static final List<String> ACHIEVEMENT_ITEMS = List.of(
            "lucky_coin", "golden_bean", "first_try_tamper", "persistence_dripper",
            "attendance_calendar", "food_truck", "quiz_crown", "fortune_cat",
            "rush_bell", "review_chain_blend", "quiz_festival_pass", "lifelong_trophy",
            "part_java_se", "part_advanced_java", "part_practical_java", "part_jakarta_ee",
            "part_professional_java", "part_production_java", "part_sdlc", "part_business_capstone");

    private static final List<String> PART_ITEMS =
            ACHIEVEMENT_ITEMS.stream().filter(id -> id.startsWith("part_")).toList();

    private static final List<String> MILESTONE_ITEMS = List.of(
            "fever_bell", "vip_guest_card", "java_relic", "espresso_synergy", "gossip_pigeon",
            "golden_lucky_coin", "branch_lantern", "crescendo_podium");

    private AchievementCheck() {
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> cafeOf(ProgressStore p, ProgressStore.CafeLearningProgress lp) {
        Map<String, Object> root = (Map<String, Object>) p.toClientJson(lp);
        return (Map<String, Object>) root.get("cafe");
    }

    private static Map<String, Object> cafeOf(ProgressStore p) {
        return cafeOf(p, ZERO);
    }

    private static long number(Object value) {
        return value instanceof Number n ? n.longValue() : 0L;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> items(ProgressStore p, ProgressStore.CafeLearningProgress lp) {
        return (List<Map<String, Object>>) (List<?>) cafeOf(p, lp).get("items");
    }

    private static List<Map<String, Object>> items(ProgressStore p) {
        return items(p, ZERO);
    }

    private static boolean has(ProgressStore p, String id) {
        return items(p).stream().anyMatch(i -> id.equals(i.get("id")));
    }

    private static boolean has(ProgressStore p, ProgressStore.CafeLearningProgress lp, String id) {
        return items(p, lp).stream().anyMatch(i -> id.equals(i.get("id")));
    }

    private static ProgressStore.CafeAward solve(ProgressStore p, String taskKey) {
        p.recordAttempt(taskKey);
        p.recordMasterySubmission(taskKey, true);
        p.markCleared(taskKey);
        return p.rewardTask(ZERO, taskKey);
    }

    /**
     * 連鎖する大当たり・抽選で来るVIP客。
     *
     * <p>どれも「いつ来るか」を予告せず、どの報酬にも同じだけ掛かる。コインのために問題や章を残したり、
     * 解く順番を変えたりする理由を作らないため。</p>
     */
    private static void luckyChainsAndVip() throws Exception {
        Path dir = Files.createTempDirectory("jq-luck-");
        Path file = dir.resolve("progress.json");
        try {
            // 装備の効果を1つずつ見るため、大当たりと連鎖だけを持たせる
            Files.writeString(file, "{\"cafe\":{\"economyVersion\":47,"
                    + "\"ownedItems\":[\"lucky_coin\",\"golden_lucky_coin\"]}}");
            ProgressStore lucky = new ProgressStore(file);
            int[] chains = new int[30];
            int hits = 0;
            for (int i = 0; i < 20_000; i++) {
                ProgressStore.CafeAward award = lucky.rewardTask(ZERO, "luck#1");
                double times = award.cash() / award.baseCash();
                if (times > 1) {
                    hits++;
                    int chain = (int) Math.round(Math.log(times / 5) / Math.log(3));
                    if (Math.abs(times - 5 * Math.pow(3, chain)) > 1e-6) {
                        throw new AssertionError("大当たりの倍率が 5×3^n ではない: " + times);
                    }
                    chains[chain]++;
                }
            }
            int chained = hits - chains[0];
            check("大当たりの約20%が連鎖する（" + chained + "/" + hits + "）",
                    chained > hits * 0.15 && chained < hits * 0.25, true);
            check("連鎖は3回より先まで続く（上限なし）",
                    java.util.Arrays.stream(chains, 4, chains.length).sum() > 0, true);

            // VIP客: 平均は8回に1回。ヒントを見た問題でも同じ
            Files.writeString(file, "{\"cleared\":{\"v#1\":{\"hintsUsed\":3},\"v#2\":{\"hintsUsed\":0}},"
                    + "\"cafe\":{\"economyVersion\":47,\"ownedItems\":[\"vip_guest_card\"]}}");
            for (String task : List.of("v#1", "v#2")) {
                ProgressStore vip = new ProgressStore(file);
                int visits = 0;
                int gap = 0;
                Set<Integer> gaps = new java.util.HashSet<>();
                for (int i = 0; i < 4_000; i++) {
                    gap++;
                    ProgressStore.CafeAward award = vip.rewardTask(ZERO, task);
                    if (award.cash() > award.baseCash()) {
                        if (award.cash() != award.baseCash() * 4) {
                            throw new AssertionError("VIP客が×4ではない: " + award);
                        }
                        visits++;
                        gaps.add(gap);
                        gap = 0;
                    }
                }
                check("VIP客は平均8回に1回・間隔はまちまち（" + task + ": " + visits + "/4000）",
                        visits > 400 && visits < 600 && gaps.size() > 10, true);
            }
            check("次にいつ来るかを画面へ渡さない",
                    cafeOf(new ProgressStore(file)).containsKey("vipNextIn"), false);
        } finally {
            Files.deleteIfExists(file);
            Files.deleteIfExists(dir);
        }
    }

    private static boolean dripped(ProgressStore.CafeAward award) {
        return award.itemEvents().stream().anyMatch(e -> e.contains("粘りのドリッパー"));
    }

    /** 保存した日付をすべて1日前へずらして読み直す（＝次の日になった状態）。 */
    private static ProgressStore nextDay(ProgressStore p, Path file) throws Exception {
        p.flushNow();
        String shifted = java.util.regex.Pattern.compile("\"(\\d{4}-\\d{2}-\\d{2})\"")
                .matcher(Files.readString(file))
                .replaceAll(m -> "\"" + LocalDate.parse(m.group(1)).minusDays(1) + "\"");
        Files.writeString(file, shifted);
        return new ProgressStore(file);
    }

    /** 全30種が見えている状態を作る。 */
    private static ProgressStore everything() throws Exception {
        Path dir = Files.createTempDirectory("jq-all-items-");
        Path file = dir.resolve("progress.json");
        Files.writeString(file,
                "{\"cafe\":{\"economyVersion\":41,\"luckyCoinUnlockSeed\":77777}}");
        ProgressStore p = new ProgressStore(file);
        for (int i = 1; i <= 400; i++) {
            p.markCleared("all#" + i);
        }
        p.ensureCafeCompletionCatchUp(400, 400);
        for (int i = 0; i < 8; i++) {
            p.recordQuiz("allq", i, 0, true, ZERO);
        }
        p.noteChapterAchievements(List.of("all#1", "all#2"));
        ProgressStore.CafeLearningProgress allParts =
                new ProgressStore.CafeLearningProgress(69, 400, ALL_PARTS);
        for (int guard = 0; guard < 10_000; guard++) {
            Map<String, Object> cafe = cafeOf(p, allParts);
            if (number(cafe.get("storeCount")) >= 5) {
                break;
            }
            Object cost = cafe.get("expansionCost");
            if (cost instanceof Number n && number(cafe.get("cash")) >= n.longValue()) {
                p.expandCafeNetwork();
            } else {
                p.rewardTask(allParts, "all#1");
            }
        }
        for (int i = 1; i <= 120; i++) {
            p.recordMasterySubmission("all#" + i, true);
        }
        p.flushNow();
        String json = Files.readString(file);
        StringBuilder days = new StringBuilder();
        LocalDate day = LearningDay.today().minusDays(2);
        for (int i = 0; i < 3; i++) {
            days.append(i == 0 ? "\"" : ",\"").append(day.plusDays(i)).append("\"");
        }
        Files.writeString(file, json.replaceFirst("\"clearDates\":\\[[^\\]]*\\]",
                "\"clearDates\":[" + days + "]")
                .replace("\"ownedItems\":[", "\"ownedItems\":[" + java.util.stream.Stream.concat(PART_ITEMS.stream(), MILESTONE_ITEMS.stream()).map(id -> "\"" + id + "\",").collect(java.util.stream.Collectors.joining()))
                .replace("\"overcomeTasks\":[]", "\"overcomeTasks\":[\"all#1\",\"all#2\",\"all#3\"]"));
        ProgressStore reloaded = new ProgressStore(file);
        Files.deleteIfExists(file);
        Files.deleteIfExists(dir);
        return reloaded;
    }

    /** 店の絵に出す見た目（店・注文売上・杯数・章・チップ・復習・自動の順）。 */
    private static String looks(ProgressStore p) {
        Map<String, Object> looks = jq.json.MiniJson.obj(cafeOf(p), "looks");
        return String.join(",", java.util.stream.Stream.of("shop", "sales", "cups", "chapter", "tips", "review", "auto")
                .map(slot -> String.valueOf(looks.get(slot))).toList());
    }

    /** ★stars 個ぶんをクリアした、設備のある進捗。 */
    private static String lookProgress(int stars, String looks) {
        String cleared = String.join(",", java.util.stream.IntStream.range(0, stars)
                .mapToObj(i -> "\"t" + i + "#1\":{\"clearedAt\":\"2026-08-10\",\"hintsUsed\":0,\"attempts\":1}").toList());
        return "{\"cleared\":{" + cleared + "},\"cafe\":{\"economyVersion\":41,\"cash\":1000000," + looks
                + "\"ownedUpgrades\":[\"welcome_mat\",\"signboard\",\"extra_mugs\"],"
                + "\"ownedAutomation\":[\"warming_pot\"]}}";
    }

    /** 置いてある飾りのid（一覧の並び順）。 */
    @SuppressWarnings("unchecked")
    private static String placedDecor(ProgressStore p) {
        return ((List<Map<String, Object>>) (List<?>) cafeOf(p).get("decor")).stream()
                .filter(d -> Boolean.TRUE.equals(d.get("placed")))
                .map(d -> (String) d.get("id"))
                .collect(java.util.stream.Collectors.joining(","));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> decorOf(ProgressStore store) {
        return (List<Map<String, Object>>) (List<?>) cafeOf(store).get("decor");
    }

    private static String revealedDecor(ProgressStore store) {
        return decorOf(store).stream().filter(d -> Boolean.TRUE.equals(d.get("revealed")))
                .map(d -> String.valueOf(d.get("id"))).collect(java.util.stream.Collectors.joining(","));
    }

    private static boolean hiddenDecorIsSecret(ProgressStore store) {
        List<Map<String, Object>> hidden = decorOf(store).stream()
                .filter(d -> !Boolean.TRUE.equals(d.get("revealed"))).toList();
        return !hidden.isEmpty() && hidden.stream().noneMatch(d ->
                d.containsKey("name") || d.containsKey("description") || d.containsKey("cost"));
    }

    private static int hints(ProgressStore store) {
        return ((List<?>) cafeOf(store).get("lockedItems")).size();
    }

    private static void check(String label, boolean actual, boolean expected) {
        if (actual != expected) {
            throw new IllegalStateException("NG " + label + ": expected=" + expected);
        }
        System.out.println((expected ? "解放された  " : "まだ出ない  ") + label);
    }

    /** ── 13. 全問制覇のあと: 感謝の手紙が届き、次の店を自分で建てられる。一度できるようになったことは、教材が増えても変わらない ── */
    private static void afterAllCleared() throws Exception {
        int all = 800;
        Path file = Files.createTempDirectory("jq-frontier-").resolve("progress.json");
        Files.writeString(file, lookProgress(all, "").replace("\"cash\":1000000", "\"cash\":6000000000000000000000"));
        ProgressStore p = new ProgressStore(file);
        check("最高ランクでも、次の店の名前は一覧の外で「これから」になっている",
                number(cafeOf(p).get("level")) == 16L && frontier(p) != null && !(boolean) cafeOf(p).get("allCleared"), true);
        check("全問制覇の前は着工できない", p.startCafeFrontier().started(), false);
        check("全問制覇の前は、とっておきの飾りに印が付く",
                decorOf(p).stream().filter(d -> Boolean.TRUE.equals(d.get("afterAll"))).count() == 6, true);
        check("とっておきの飾りは買えない",
                p.purchaseCafeDecor("balloonsign").error().contains("すべてクリア"), true);

        check("まだ1問残っていれば、全問制覇にならない", p.ensureCafeCompletionCatchUp(all, all + 1) == 0
                && !(boolean) cafeOf(p).get("allCleared"), true);
        p.ensureCafeCompletionCatchUp(all, all);
        check("全問制覇で、感謝の手紙が自動で届く", ownsLetter(p), true);
        ProgressStore.CafeAward fresh = p.rewardTask(ZERO, "t0#1");
        check("感謝の手紙は、新しい問題の正解にも付く", fresh.itemEvents().stream().anyMatch(e -> e.contains("感謝の手紙")), true);
        check("初めて解いたその日の復習では、手紙はもう届かない（同じ問題は1日1回）",
                p.rewardEarlyReview(ZERO, "t0#1", true).cash() == 0, true);
        double before = cafeCash(p);
        ProgressStore.CafeAward review = p.rewardReview(ZERO, "t1#1", true);
        check("感謝の手紙は、たくさん持っていれば上限の80京コインを復習に足す（倍率も掛かる）",
                review.cash() >= 8e17 && Math.abs(cafeCash(p) - before - review.cash()) <= 1e7, true);
        check("同じ問題の復習は、1日に1回だけ", p.rewardEarlyReview(ZERO, "t1#1", true).cash() == 0, true);
        for (int i = 2; i < 12; i++) {
            check("早めの復習の枠を使い切っても、感謝の手紙は届く", p.rewardEarlyReview(ZERO, "t" + i + "#1", true).cash() >= 1.6e16, true);
        }

        check("200京コインなら5%の10京、使い切った人には下限の1.6京コインが届く",
                thanksFor("2000000000000000000") == 1e17 && thanksFor("0") == 1.6e16, true);

        crownReviewHits();
        crownNeedsEveryRelic();
        usualTaskIsTheAverage();

        // 教材が増えても、できるようになったことは取り消さない
        p.ensureCafeCompletionCatchUp(all, all + 50);
        p.flushNow();
        p = new ProgressStore(file);
        check("問題が増えたあとも、読み直したあとも、着工できる", (boolean) cafeOf(p).get("allCleared")
                && p.startCafeFrontier().started(), true);
        check("2度は着工できない", p.startCafeFrontier().started(), false);
        check("着工すると工事中になり、絵は1枚目から", number(frontier(p).get("done")) == 0L
                && number(frontier(p).get("site")) == 1L && Boolean.TRUE.equals(frontier(p).get("building")), true);
        for (int i = 0; i < 60; i++) {
            p.rewardReview(ZERO, "t" + i + "#1", true);
            p.rewardReview(ZERO, "t" + i + "#1", true);
        }
        check("工事は、違う問題の正解だけを数える", number(frontier(p).get("done")) == 60L
                && number(frontier(p).get("site")) == 2L, true);
        p.flushNow();
        p = new ProgressStore(file);
        check("工事の途中から続けられる", number(frontier(p).get("done")) == 60L, true);
        for (int i = 60; i < 99; i++) {
            p.rewardReview(ZERO, "t" + i + "#1", true);
        }
        check("99問ではまだ開かず、絵は3枚目", number(cafeOf(p).get("level")) == 16L
                && number(frontier(p).get("site")) == 3L, true);
        double order = number(cafeOf(p).get("cupsPerOrder"));
        p.rewardReview(ZERO, "t99#1", true);
        check("100問で開店する", number(cafeOf(p).get("level")) == 17L && frontier(p) == null, true);
        check("店が変わっても、売れる杯数は変わらない", number(cafeOf(p).get("cupsPerOrder")) == order, true);
        check("次に建てる店が無ければ、着工できない", p.startCafeFrontier().started(), false);
        check("開店した店の見た目と前の店を選べる", p.chooseCafeLook("shop", 16) == null
                && p.chooseCafeLook("shop", 17) == null, true);
        p.ensureCafeCompletionCatchUp(all, all + 200);
        p.flushNow();
        p = new ProgressStore(file);
        check("開いた店は、問題が増えても読み直しても閉じない", number(cafeOf(p).get("level")) == 17L, true);
        p.resetAll();
        check("リセットで最初の店へ戻る", number(cafeOf(p).get("level")) == 1L
                && !(boolean) cafeOf(p).get("allCleared"), true);
    }

    /** うわさの伝書バト: 大当たりのたびに全報酬が育ち、読み直しても消えず、リセットで0に戻る。 */
    private static void jackpotsKeepGrowing() throws Exception {
        Path file = Files.createTempDirectory("jq-pigeon-").resolve("progress.json");
        Files.writeString(file, "{\"cafe\":{\"economyVersion\":48,"
                + "\"ownedItems\":[\"lucky_coin\",\"golden_lucky_coin\",\"gossip_pigeon\"]}}");
        ProgressStore p = new ProgressStore(file);
        int expected = 0;
        for (int i = 0; i < 400; i++) {
            ProgressStore.CafeAward award = p.rewardTask(ZERO, "luck#1");
            expected += award.steps().size();      // 大当たりで1段、連鎖1回ごとに1段
            double always = award.cash() / award.baseCash();
            for (ProgressStore.RewardStep step : award.steps()) {
                always /= step.times();
            }
            if (Math.abs(always - (1 + expected / 100.0)) > 1e-3) {
                throw new AssertionError("伝書バトの上乗せが合わない: ×" + always + "（大当たり" + expected + "）");
            }
        }
        check("大当たりと連鎖の数だけ、全報酬が+1%ずつ育つ（+" + expected + "%）", expected > 5, true);
        check("育った数は画面に出る", number(cafeOf(p).get("luckyGrowthPercent")) == expected
                && items(p).stream().anyMatch(i -> i.get("description").toString().contains("　いま+")), true);
        p.flushNow();
        check("読み直しても、育った数は残る",
                number(cafeOf(new ProgressStore(file)).get("luckyGrowthPercent")) == expected, true);
        p.resetAll();
        check("リセットで、育った数も消える", number(cafeOf(p).get("luckyGrowthPercent")) == 0, true);
    }

    /** 重ね技の指揮台: 同時発動2つで×2、3つで×4、4つで×8。 */
    private static void stackedHitsDouble() throws Exception {
        Path file = Files.createTempDirectory("jq-podium-").resolve("progress.json");
        Files.writeString(file, "{\"cafe\":{\"economyVersion\":48,\"ownedItems\":[\"lucky_coin\",\"golden_bean\","
                + "\"rush_bell\",\"vip_guest_card\",\"espresso_synergy\",\"crescendo_podium\"]}}");
        ProgressStore p = new ProgressStore(file);
        Set<Integer> seen = new java.util.TreeSet<>();
        for (int i = 0; i < 20_000; i++) {
            List<ProgressStore.RewardStep> steps = p.rewardTask(ZERO, "stack#1").steps();
            int hits = (int) steps.stream().filter(s -> !s.name().equals("同時発動")).count();
            double times = steps.stream().filter(s -> s.name().equals("同時発動"))
                    .mapToDouble(ProgressStore.RewardStep::times).findFirst().orElse(1);
            if (times != (hits < 2 ? 1 : 1 << (hits - 1))) {
                throw new AssertionError(hits + "つ同時で×" + times);
            }
            seen.add(hits);
        }
        check("同時発動は2つで×2、3つで×4、4つで×8（出た数: " + seen + "）", seen.contains(3) && seen.contains(4), true);
    }

    /** のれん分けの大ちょうちん: 店舗100店ごとに、全報酬へ×1.05が重なる。99店ではまだ増えない。 */
    private static void storesMultiply() throws Exception {
        for (int stores : new int[] {99, 100, 250, 2048}) {
            double[] cash = new double[2];
            String shown = "";
            for (int owned = 0; owned < 2; owned++) {
                Path file = Files.createTempDirectory("jq-lantern-").resolve("progress.json");
                Files.writeString(file, "{\"cafe\":{\"economyVersion\":50,\"storeCount\":" + stores
                        + ",\"ownedItems\":[" + (owned == 1 ? "\"branch_lantern\"" : "") + "]}}");
                ProgressStore p = new ProgressStore(file);
                cash[owned] = p.rewardTask(ZERO, "lantern#1").cash();
                shown = items(p).stream().map(i -> i.get("description").toString())
                        .filter(d -> d.contains("　いま×")).findFirst().orElse("");
            }
            double expected = Math.pow(1.05, stores / 100);
            check(stores + "店なら、大ちょうちんで全報酬が×" + String.format("%.2f", expected),
                    Math.abs(cash[1] / cash[0] - expected) < 2e-3
                            && shown.endsWith(String.format("　いま×%.2f", expected)), true);
        }
    }

    /** 王冠: 手紙のコインも×2になり、復習でもコンボとラッシュが動く。新しい問題とは別に数える。 */
    private static void crownReviewHits() throws Exception {
        check("王冠が無ければ、復習ではコンボもラッシュも動かない", reviewHits("", 30).equals(""), true);
        check("王冠があれば、復習5問ごとにコンボ、3問ごとに次の3問がラッシュ（早めの復習の枠のあとも続く）",
                reviewHits("\"meister_crown\",", 15).equals("4R 5CR 6R 10CR 11R 12R 15C"), true);
        check("王冠で、手紙のコインが×2になる", thanksFor("2000000000000000000", "\"meister_crown\"") == 2e17, true);
    }

    /** 自動売上の元になる「ふだんの1問の売上」は、大当たりやVIP客の無い店で問題を解き続けたときの平均と合う。 */
    private static void usualTaskIsTheAverage() throws Exception {
        for (String items : List.of("", "\"golden_bean\"", "\"rush_bell\"", "\"golden_bean\",\"rush_bell\"",
                "\"golden_bean\",\"rush_bell\",\"espresso_synergy\",\"part_java_se\",\"meister_crown\"")) {
            Path file = Files.createTempDirectory("jq-usual-").resolve("progress.json");
            Files.writeString(file, lookProgress(800, "\"ownedItems\":[" + items + "],"));
            ProgressStore p = new ProgressStore(file);
            double usual = ((Number) cafeOf(p).get("usualTaskCash")).doubleValue();
            double total = 0;
            for (int i = 0; i < 30; i++) {      // コンボは5問、ラッシュは6問でひと回りするので、30問で平均になる
                total += p.rewardTask(ZERO, "t" + i + "#1").cash();
            }
            check("ふだんの1問の売上は、30問の平均と合う: [" + items.replace("\"", "") + "]",
                    Math.abs(total / 30 / usual - 1) < 0.001, true);
        }
    }

    /** 王冠は、編クリアの記念品を8つとも集めた人にだけ現れる。 */
    private static void crownNeedsEveryRelic() throws Exception {
        Path file = Files.createTempDirectory("jq-relics-").resolve("progress.json");
        Files.writeString(file, lookProgress(800, "").replace("\"cash\":1000000", "\"cash\":60000000000000000000"));
        ProgressStore p = new ProgressStore(file);
        ProgressStore.CafeLearningProgress capstone =
                new ProgressStore.CafeLearningProgress(3, 30, Set.of("business-capstone"));
        p.rewardReview(capstone, "t0#1", false);
        check("総合演習編だけを制覇すると、盾が現れる", has(p, "part_business_capstone"), true);
        check("総合演習編だけでは、王冠は現れない", has(p, "meister_crown"), false);
        ProgressStore.CafeLearningProgress every = new ProgressStore.CafeLearningProgress(71, 800, ALL_PARTS);
        p.rewardReview(every, "t1#1", false);
        for (String id : PART_ITEMS) {
            check("記念品がそろうまで、王冠は現れない", has(p, "meister_crown"), false);
            check("王冠は、まだ買えない", p.purchaseCafeItem("meister_crown").purchased(), false);
            check("記念品を買える: " + id, p.purchaseCafeItem(id).purchased(), true);
        }
        check("8つ目の記念品を買うと、すぐに王冠が現れる", has(p, "meister_crown"), true);
        check("王冠を買える", p.purchaseCafeItem("meister_crown").purchased(), true);
    }

    /** いまの教材を全部解いても届かない終盤プロジェクトは出さない。教材が増えたら、また出る。 */
    private static void unreachableInvestmentIsHidden(Path dir) throws Exception {
        Path file = dir.resolve("investment.json");
        Files.writeString(file, lookProgress(863, "\"investmentLevel\":18,"));
        ProgressStore p = new ProgressStore(file);
        p.ensureCafeCompletionCatchUp(863, 863);
        check("全863★では、★870の終盤プロジェクトを出さない", cafeOf(p).get("endgameInvestment") == null, true);
        check("出していない終盤プロジェクトは買えない", p.purchaseCafeInvestment().purchased(), false);
        p.ensureCafeCompletionCatchUp(863, 869);
        check("★1つでも足りなければ出さない", cafeOf(p).get("endgameInvestment") == null, true);
        p.ensureCafeCompletionCatchUp(863, 870);
        check("教材が★870まで増えたら、また出る", cafeOf(p).get("endgameInvestment") != null, true);
        p.ensureCafeCompletionCatchUp(848, 863);
        check("教材から消えた問題の★も、届くかどうかに数える", cafeOf(p).get("endgameInvestment") != null, true);
    }

    /** 早めの復習を {@code count} 問して、コンボ（C）とラッシュ（R）が当たった回を並べる。途中で一度読み直す。 */
    private static String reviewHits(String crown, int count) throws Exception {
        Path file = Files.createTempDirectory("jq-crown-").resolve("progress.json");
        Files.writeString(file, lookProgress(800, "\"ownedItems\":[" + crown + "\"golden_bean\",\"rush_bell\"],"));
        ProgressStore p = new ProgressStore(file);
        p.ensureCafeCompletionCatchUp(800, 800);
        Object fresh = List.of(cafeOf(p).get("comboNextIn"), cafeOf(p).get("rushCharge"), cafeOf(p).get("rushRemaining"));
        List<String> hits = new java.util.ArrayList<>();
        for (int i = 1; i <= count; i++) {
            List<String> names = p.rewardEarlyReview(ZERO, "t" + i + "#1", false).steps().stream()
                    .map(ProgressStore.RewardStep::name).toList();
            check("同じ問題では進まない", p.rewardEarlyReview(ZERO, "t" + i + "#1", false).cash() == 0, true);
            String hit = (names.contains("コンボ") ? "C" : "") + (names.contains("満席ラッシュ") ? "R" : "");
            if (!hit.isEmpty()) {
                hits.add(i + hit);
            }
            if (i == 8) {
                p.flushNow();
                p = new ProgressStore(file);
            }
        }
        check("復習では、新しい問題のコンボとラッシュは進まない", fresh.equals(List.of(cafeOf(p).get("comboNextIn"),
                cafeOf(p).get("rushCharge"), cafeOf(p).get("rushRemaining"))), true);
        return String.join(" ", hits);
    }

    private static double thanksFor(String cash) throws Exception {
        return thanksFor(cash, "");
    }

    /** 残高が {@code cash} の全問制覇した人に、早めの復習の枠を使い切ったあとの1問で届くコイン。 */
    private static double thanksFor(String cash, String items) throws Exception {
        Path file = Files.createTempDirectory("jq-thanks-").resolve("progress.json");
        Files.writeString(file, lookProgress(800, "\"ownedItems\":[" + items + "],").replace("\"cash\":1000000", "\"cash\":" + cash));
        ProgressStore p = new ProgressStore(file);
        p.ensureCafeCompletionCatchUp(800, 800);
        for (int i = 0; i < 6; i++) {
            p.rewardEarlyReview(ZERO, "t" + i + "#1", false);
        }
        p.flushNow();
        Files.writeString(file, Files.readString(file).replaceFirst("\"cash\":[0-9.Ee+]+", "\"cash\":" + cash));
        return new ProgressStore(file).rewardEarlyReview(ZERO, "t9#1", false).cash();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> frontier(ProgressStore p) {
        return (Map<String, Object>) cafeOf(p).get("frontier");
    }

    private static double cafeCash(ProgressStore p) {
        return ((Number) cafeOf(p).get("cash")).doubleValue();
    }

    private static boolean ownsLetter(ProgressStore p) {
        return ((List<?>) cafeOf(p).get("ownedItems")).contains("thanks_letter");
    }

    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("jq-achievement-");
        Path file = dir.resolve("progress.json");
        try {
            // ── 1. 初期状態では達成型アイテムは1つも現れない ────────────────
            ProgressStore fresh = new ProgressStore(file);
            for (String id : ACHIEVEMENT_ITEMS) {
                check("初期状態: " + id, has(fresh, id), false);
            }
            check("初期状態で見えるヒントは3つだけ", hints(fresh) == 3, true);

            // ── 2. ラッキーコイン: 3%抽選＋30回天井で確定解放 ──────────────
            Path luckyFile = dir.resolve("lucky.json");
            Files.writeString(luckyFile,
                    "{\"cafe\":{\"economyVersion\":41,\"luckyCoinUnlockSeed\":47}}");
            ProgressStore lucky = new ProgressStore(luckyFile);
            for (int i = 0; i < 20; i++) {
                lucky.recordMasterySubmission("luck#failed", false);
            }
            check("不正解では抽選されない: lucky_coin", has(lucky, "lucky_coin"), false);
            for (int i = 1; i <= 30; i++) {
                lucky.recordMasterySubmission("luck#" + i, true);
                lucky.markCleared("luck#" + i);
            }
            check("30問正解の天井で必ず解放: lucky_coin", has(lucky, "lucky_coin"), true);
            int found = items(lucky).size();
            check("ヒントは見つけた数に応じて増える（2個ごとに1つ・最大6つ）",
                    found >= 2 && hints(lucky) == Math.min(6, 3 + found / 2), true);
            Map<String, Object> luckyItem = items(lucky).stream()
                    .filter(item -> "lucky_coin".equals(item.get("id")))
                    .findFirst().orElseThrow();
            check("価格は77,777", number(luckyItem.get("cost")) == 77_777L, true);
            while (number(cafeOf(lucky).get("cash")) < 77_777L) {
                lucky.rewardTask(ZERO, "luck#fund");
            }
            check("77,777コインで購入できる",
                    lucky.purchaseCafeItem("lucky_coin").purchased(), true);
            boolean jackpot = false;
            for (int i = 0; i < 200 && !jackpot; i++) {
                long normalCash = number(cafeOf(lucky).get("nextOrderCash"));
                ProgressStore.CafeAward award = lucky.rewardTask(ZERO, "luck#draw");
                jackpot = award.itemEvents().stream().anyMatch(ev -> ev.contains("大当たり"));
                if (jackpot) {
                    check("大当たり時は×5倍", award.cash() == normalCash * 5L, true);
                    check("baseCashに元額が入る", award.baseCash() == normalCash, true);
                    // 画面は、この内訳の順に倍率を見せて金額を増やす
                    check("倍率の内訳は元の額から始まり、受け取った額で終わる",
                            award.startCash() == normalCash && award.steps().size() == 1
                                    && award.steps().get(0).times() == 5.0
                                    && award.steps().get(0).cash() == award.cash()
                                    && award.itemEvents().contains(award.steps().get(0).event()), true);
                    ProgressStore.CafeAward both = award.plus(award, "章制覇ボーナス");
                    check("章のぶんを足した内訳も、合計で終わる",
                            both.steps().size() == 3 && both.steps().get(1).times() == 0
                                    && both.steps().get(1).cash() == award.cash() + award.startCash()
                                    && both.steps().get(2).cash() == both.cash(), true);
                }
            }
            check("大当たり演出が発生する", jackpot, true);

            // ── 3. 無傷20問連続 → 生涯学習トロフィー / 5問同日 → コンボ ────
            for (int i = 1; i <= 4; i++) {
                fresh.markCleared("x-1#" + i);
            }
            check("同日4問では出ない: golden_bean", has(fresh, "golden_bean"), false);
            fresh.markCleared("x-1#5");
            check("同日5問で解放: golden_bean", has(fresh, "golden_bean"), true);

            for (int i = 6; i <= 19; i++) {
                fresh.markCleared("x-1#" + i);
            }
            check("19問では出ない: lifelong_trophy", has(fresh, "lifelong_trophy"), false);
            fresh.markCleared("x-1#20");
            check("20問連続無傷で解放: lifelong_trophy", has(fresh, "lifelong_trophy"), true);

            // ── 4. 失敗した問題を別の日に失敗なしで正解（異なる3問） → 粘りのドリッパー ──
            Path stumbleFile = dir.resolve("stumble.json");
            ProgressStore stumble = new ProgressStore(stumbleFile);
            for (int i = 1; i <= 5; i++) {
                for (int n = 0; n < (i <= 2 ? 3 : 1); n++) {   // 1・2は3回目でクリア、3〜5は一発
                    stumble.recordAttempt("y-1#" + i);
                }
                stumble.markCleared("y-1#" + i);
            }
            for (int i = 0; i < 10; i++) {
                stumble.recordAttempt("y-1#1");
                stumble.recordMasterySubmission("y-1#1", false, true);
            }
            for (int i = 1; i <= 5; i++) {
                stumble.recordMasterySubmission("y-1#" + i, true, true);
            }
            check("何度も提出したり、クリアした日に復習しただけでは出ない: persistence_dripper",
                    has(stumble, "persistence_dripper"), false);

            stumble = nextDay(stumble, stumbleFile);
            stumble.recordMasterySubmission("y-1#1", true, true);
            stumble.recordMasterySubmission("y-1#2", true, false);   // 通常の画面（前の解答が入っている）
            stumble.recordMasterySubmission("y-1#3", false, true);   // 一発だった問題に、復習で失敗
            stumble.recordMasterySubmission("y-1#3", true, true);
            stumble.recordMasterySubmission("y-1#3", true, true);
            stumble.recordMasterySubmission("y-1#4", true, true);
            stumble.recordMasterySubmission("y-1#5", true, true);
            check("失敗した当日・通常の画面・一発の問題は数えない: persistence_dripper",
                    has(stumble, "persistence_dripper"), false);

            stumble = nextDay(stumble, stumbleFile);
            stumble.recordMasterySubmission("y-1#1", true, true);
            stumble.recordMasterySubmission("y-1#2", true, true);
            check("同じ問題は1回だけ数え、2問では出ない: persistence_dripper",
                    has(stumble, "persistence_dripper"), false);
            stumble.recordMasterySubmission("y-1#3", true, true);
            check("異なる3問の克服で解放: persistence_dripper", has(stumble, "persistence_dripper"), true);

            // 復習をしない人も、解けなかった問題へ別の日に戻れば取れる
            Path comeBackFile = dir.resolve("come-back.json");
            ProgressStore comeBack = new ProgressStore(comeBackFile);
            for (int i = 1; i <= 4; i++) {
                comeBack.recordMasterySubmission("z-1#" + i, false);
            }
            comeBack.recordMasterySubmission("z-1#4", true);
            comeBack.markCleared("z-1#4");
            comeBack = nextDay(comeBack, comeBackFile);
            for (int i = 1; i <= 2; i++) {
                comeBack.recordMasterySubmission("z-1#" + i, true);
                comeBack.markCleared("z-1#" + i);
            }
            check("失敗した当日のクリアは数えない: persistence_dripper",
                    has(comeBack, "persistence_dripper"), false);
            comeBack.recordMasterySubmission("z-1#3", true);
            check("別の日に3問クリアで解放: persistence_dripper", has(comeBack, "persistence_dripper"), true);

            // 効果: 克服した提出だけが2倍。提出の回数では増えず、同じ問題では1回きり
            comeBack.recordMasterySubmission("z-1#5", false);
            for (int i = 0; i < 9; i++) {
                comeBack.recordAttempt("z-1#6");
            }
            comeBack.flushNow();
            Files.writeString(comeBackFile, Files.readString(comeBackFile)
                    .replaceFirst("\"cash\":\\d+", "\"cash\":12000"));
            comeBack = new ProgressStore(comeBackFile);
            check("ドリッパーを買える", comeBack.purchaseCafeItem("persistence_dripper").purchased(), true);
            comeBack = nextDay(comeBack, comeBackFile);
            check("何度も提出してもドリッパーは効かない", dripped(solve(comeBack, "z-1#6")), false);
            check("別の日に戻ってクリアするとドリッパーが効く", dripped(solve(comeBack, "z-1#5")), true);
            comeBack.recordMasterySubmission("z-1#4", false, true);
            comeBack = nextDay(comeBack, comeBackFile);
            comeBack.recordMasterySubmission("z-1#4", true, true);
            ProgressStore.CafeAward overcame = comeBack.rewardReview(ZERO, "z-1#4", false);
            check("復習で克服してもドリッパーが効く", dripped(overcame), true);
            check("増えるのは2倍", overcame.cash() == overcame.baseCash() * 2, true);
            comeBack.recordMasterySubmission("z-1#4", false, true);
            comeBack = nextDay(comeBack, comeBackFile);
            comeBack.recordMasterySubmission("z-1#4", true, true);
            check("同じ問題で2回目は効かない", dripped(comeBack.rewardReview(ZERO, "z-1#4", false)), false);

            // ── 5. クイズ8問連続（初回 or 復習） → ひらめきメガホン ────────
            for (int i = 0; i < 7; i++) {
                fresh.recordQuiz("q-1", i, 0, true, ZERO);
            }
            check("7問では出ない: quiz_crown", has(fresh, "quiz_crown"), false);
            fresh.recordQuiz("q-1", 6, 0, true, ZERO);
            check("答え直しでは伸びない: quiz_crown", has(fresh, "quiz_crown"), false);
            fresh.recordQuiz("q-1", 7, 0, true, ZERO);
            check("8問連続で解放: quiz_crown", has(fresh, "quiz_crown"), true);

            // 復習でも8問連続で取り返せる
            ProgressStore exhausted = new ProgressStore(dir.resolve("exhausted.json"));
            for (int i = 0; i < 20; i++) {
                exhausted.recordQuiz("w-1", i, i % 3 == 0 ? 1 : 0, i % 3 != 0, ZERO);
            }
            check("初回連続なし: quiz_crown", has(exhausted, "quiz_crown"), false);
            for (int i = 0; i < 7; i++) {
                exhausted.recordQuizReview("w-1", i, true, true);
            }
            check("復習7問では出ない: quiz_crown", has(exhausted, "quiz_crown"), false);
            exhausted.recordQuizReview("w-1", 7, true, true);
            check("復習8問連続で解放: quiz_crown", has(exhausted, "quiz_crown"), true);

            // ── 6. ★45 → 満席ラッシュベル ────────────────────────────────
            for (int i = 21; i <= 44; i++) {
                fresh.markCleared("x-2#" + i);
            }
            check("★44では出ない: rush_bell", has(fresh, "rush_bell"), false);
            fresh.markCleared("x-2#45");
            check("★45で解放: rush_bell", has(fresh, "rush_bell"), true);

            // ── 7. 復習10問 → 復習ブーストブレンド / 復習120問 → 復習ノート ─
            ProgressStore rev = new ProgressStore(dir.resolve("review.json"));
            for (int i = 1; i <= 120; i++) {
                rev.markCleared("r-1#" + i);
            }
            for (int i = 1; i <= 9; i++) {
                rev.recordMasterySubmission("r-1#" + i, true);
            }
            check("復習9問では出ない: review_chain_blend", has(rev, "review_chain_blend"), false);
            rev.recordMasterySubmission("r-1#10", true);
            check("復習10問で解放: review_chain_blend", has(rev, "review_chain_blend"), true);
            for (int i = 11; i <= 119; i++) {
                rev.recordMasterySubmission("r-1#" + i, true);
            }
            check("復習119問では出ない: quiz_festival_pass", has(rev, "quiz_festival_pass"), false);
            rev.recordMasterySubmission("r-1#120", true);
            check("復習120問で解放: quiz_festival_pass", has(rev, "quiz_festival_pass"), true);

            // ── 8. 全8編制覇レリックの解放 ────────────────────────────────
            ProgressStore partsStore = new ProgressStore(dir.resolve("parts.json"));
            ProgressStore.CafeLearningProgress onePart =
                    new ProgressStore.CafeLearningProgress(22, 267, Set.of("java-se"));
            check("Java基礎編制覇で解放: part_java_se",
                    has(partsStore, onePart, "part_java_se"), true);
            check("未制覇の編は出ない: part_jakarta_ee",
                    has(partsStore, onePart, "part_jakarta_ee"), false);

            // ── 9. 完走で届くのは感謝の手紙だけ（節目型5アイテムは買う） ──────────
            Path catchUpFile = dir.resolve("catch-up.json");
            ProgressStore catchUp = new ProgressStore(catchUpFile);
            for (int i = 1; i <= 475; i++) {
                catchUp.markCleared("c-1#" + i);
            }
            check("未完走では記念品を贈らない",
                    catchUp.ensureCafeCompletionCatchUp(474, 475) == 0, true);
            int granted = catchUp.ensureCafeCompletionCatchUp(475, 475);
            check("完走時に贈るのは、感謝の手紙だけ", granted == 1 && ownsLetter(catchUp), true);
            for (String id : MILESTONE_ITEMS) {
                check("節目型アイテムは、完走しても買うまで持っていない: " + id,
                        items(catchUp, ZERO).stream().noneMatch(i -> id.equals(i.get("id"))
                                && Boolean.TRUE.equals(i.get("owned"))), true);
            }
            check("感謝の手紙は重複しない",
                    catchUp.ensureCafeCompletionCatchUp(475, 475) == 0, true);

            // ── 10. 全30種が出揃い、1枚1効果（ラッキーと王冠だけ2）を守る ────────
            ProgressStore all = everything();
            List<Map<String, Object>> allItems = items(all,
                    new ProgressStore.CafeLearningProgress(69, 400, ALL_PARTS));
            check("全30種が揃う（" + allItems.size() + "）", allItems.size() == 30, true);
            for (Map<String, Object> item : allItems) {
                @SuppressWarnings("unchecked")
                List<Map<String, Object>> effects =
                        (List<Map<String, Object>>) (List<?>) item.get("effects");
                int allowed = List.of("lucky_coin", "meister_crown").contains(item.get("id")) ? 2 : 1;
                check("効果は" + allowed + "つ: " + item.get("name"),
                        effects.size() == allowed, true);
            }

            luckyChainsAndVip();
            jackpotsKeepGrowing();
            stackedHitsDouble();
            storesMultiply();
            unreachableInvestmentIsHidden(dir);

            // ── 11. 飾り: 買う・付け替える・しまうが保存され、持っている数だけ居心地（コイン）が上がる ──
            Path decorDir = Files.createTempDirectory("jq-decor-");
            Path decorFile = decorDir.resolve("progress.json");
            Files.writeString(decorFile, "{\"cafe\":{\"economyVersion\":41,\"cash\":20000,"
                    + "\"ownedDecor\":[\"woodbench\",\"no_such\"],"
                    + "\"placedDecor\":{\"seat\":\"woodbench\",\"yard\":\"fountain\",\"sign\":\"woodbench\"}}}");
            ProgressStore decor = new ProgressStore(decorFile);
            check("持っていない飾り・違う場所の飾りは読み込まない", placedDecor(decor).equals("woodbench"), true);
            long orderCash = number(cafeOf(decor).get("nextOrderCash"));
            check("飾りを買って置ける", decor.purchaseCafeDecor("flowerbed").done(), true);
            check("価格ぶんだけ減る", number(cafeOf(decor).get("cash")) == 6_000L, true);
            check("同じ飾りは2度買えない", decor.purchaseCafeDecor("flowerbed").done(), false);
            check("コインが足りないと買えない", decor.purchaseCafeDecor("doghouse").done(), false);
            check("見えているのは、持っている物と場所ごとの次の1つだけ",
                    revealedDecor(decor).equals("painting,striperug,gramophone,boardsign,woodbench,terrace,flowerbed,doghouse"), true);
            check("影だけの飾りは、名前も値段も渡さない", hiddenDecorIsSecret(decor), true);
            check("影だけの飾りは買えない",
                    decor.purchaseCafeDecor("fountain").error().contains("1つ前の飾り"), true);
            check("持っていない飾りは置けない", decor.placeCafeDecor("yard", "fountain").done(), false);
            check("違う場所には置けない", decor.placeCafeDecor("sign", "flowerbed").done(), false);
            check("知らない場所には置けない", decor.placeCafeDecor("roof", "flowerbed").done(), false);
            check("しまえる", decor.placeCafeDecor("seat", "").done()
                    && placedDecor(decor).equals("flowerbed"), true);
            check("しまった飾りをまた置ける", decor.placeCafeDecor("seat", "woodbench").done()
                    && placedDecor(decor).equals("woodbench,flowerbed"), true);
            check("飾り2つで居心地は+4%", number(cafeOf(decor).get("comfortPercent")) == 4L, true);
            check("居心地のぶんだけコインが増える（+2% → +4%）",
                    Math.abs(number(cafeOf(decor).get("nextOrderCash")) - orderCash * 104.0 / 102.0) <= 1.0, true);
            long cosy = number(cafeOf(decor).get("nextOrderCash"));
            check("しまっても居心地は下がらない", decor.placeCafeDecor("yard", "").done()
                    && number(cafeOf(decor).get("nextOrderCash")) == cosy, true);
            check("しまった庭の飾りを戻せる", decor.placeCafeDecor("yard", "flowerbed").done(), true);
            decor.flushNow();
            check("保存して読み直しても同じ飾りが並ぶ",
                    placedDecor(new ProgressStore(decorFile)).equals("woodbench,flowerbed"), true);
            decor.resetAll();
            check("リセットで飾りも消える", placedDecor(decor).isEmpty(), true);

            // ── 12. 模様替え: 見た目だけを前の物に替えられ、効果は変わらず、新しい店が開いたら一度聞く ──
            Path lookFile = Files.createTempDirectory("jq-look-").resolve("progress.json");
            Files.writeString(lookFile, lookProgress(18, "\"looks\":{\"tips\":3,\"roof\":2},"));
            ProgressStore look = new ProgressStore(lookFile);
            check("最初は、いちばん新しい見た目", looks(look).equals("3,2,1,0,0,0,1"), true);
            long lookCash = number(cafeOf(look).get("nextOrderCash"));
            check("店を前の見た目にできる", look.chooseCafeLook("shop", 2) == null, true);
            check("設備を前の見た目にできる", look.chooseCafeLook("sales", 1) == null, true);
            check("選んだ見た目が出る", looks(look).equals("2,1,1,0,0,0,1"), true);
            check("見た目を替えてもランクと売上は変わらない", number(cafeOf(look).get("level")) == 3L
                    && number(cafeOf(look).get("nextOrderCash")) == lookCash, true);
            check("まだ開いていない店は選べない", look.chooseCafeLook("shop", 4) != null, true);
            check("持っていない設備は選べない", look.chooseCafeLook("chapter", 1) != null, true);
            check("知らない場所は選べない", look.chooseCafeLook("roof", 1) != null, true);
            check("同じランクの間は、新しい店を見せない", cafeOf(look).get("shopLookAsk").equals(true), false);
            check("前の見た目にしていても、新しい設備を買うとそれが置かれる",
                    look.purchaseCafeUpgrade("grinder").purchased() && looks(look).equals("2,3,1,0,0,0,1"), true);
            check("買ったあとも、また前の見た目に戻せる", look.chooseCafeLook("sales", 1) == null, true);
            look.flushNow();
            String saved = Files.readString(lookFile);
            check("保存して読み直しても同じ見た目", looks(new ProgressStore(lookFile)).equals("2,1,1,0,0,0,1"), true);
            check("見た目の記録が進捗に入る", saved.contains("\"looks\"") && saved.contains("\"shopLookRank\""), true);
            Files.writeString(lookFile, lookProgress(40, "\"looks\":{\"shop\":2},\"shopLookRank\":3,"));
            ProgressStore risen = new ProgressStore(lookFile);
            check("店を固定したままランクが上がったら、新しい店を見せる", cafeOf(risen).get("shopLookAsk").equals(true), true);
            check("今のままを選べる", risen.chooseCafeLook("shop", 2) == null
                    && looks(risen).startsWith("2,") && cafeOf(risen).get("shopLookAsk").equals(false), true);
            check("最新を選ぶと固定が外れる", risen.chooseCafeLook("shop", 4) == null, true);
            risen.flushNow();
            check("固定していない人の店は、最新のまま", looks(new ProgressStore(lookFile)).startsWith("4,"), true);
            risen.chooseCafeLook("shop", 1);
            risen.resetAll();
            check("リセットで模様替えも消える", looks(risen).equals("1,0,0,0,0,0,0"), true);

            afterAllCleared();

            System.out.println("\nACHIEVEMENTS OK: 全30種の解放条件・天井付き抽選・編制覇レリック・新メカニクス・飾り・模様替え・全問制覇のあとを確認しました");
        } finally {
            for (String name : new String[] {
                    "progress.json", "lucky.json", "exhausted.json",
                    "stumble.json", "come-back.json",
                    "review.json", "parts.json", "catch-up.json" }) {
                Files.deleteIfExists(dir.resolve(name));
            }
            try {
                Files.deleteIfExists(dir);
            } catch (java.nio.file.DirectoryNotEmptyException ignored) {
                // 裏の自動保存が、消した直後に書き戻すことがある。一時ディレクトリの残りは判定に関係ない
            }
        }
    }
}
