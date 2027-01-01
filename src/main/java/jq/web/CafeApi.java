package jq.web;

import jq.content.Chapter;
import jq.content.Curriculum;
import jq.content.CurriculumPart;
import jq.json.MiniJson;
import jq.progress.ProgressStore;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

/**
 * カフェ画面のAPI（{@code /api/cafe/*}）。
 *
 * <p>設備・アイテム・自動営業・出店・終盤投資の購入と、画面表示中の自動売上を受ける。
 * 学習の採点（{@code /api/submit} や {@code /api/quiz}）とは目的が別で、
 * 混ぜておくと {@link ApiHandler} が「採点の入口」と「経営の入口」の両方になってしまうため
 * ここへ分けている。振り分けは {@code ApiHandler} の1箇所に残してある。</p>
 *
 * <p>どの口も、応答に {@code delta.progress} を載せて返す。買った直後の残高や解放状況が
 * 画面へ即座に反映されるようにするためで、問題やレッスンの進捗は動かないので送らない。</p>
 *
 * <p>経済の規則そのものは持たない（{@code jq.progress.CafeEconomy} にある）。
 * ここが行うのは入力の確認と、断られた理由をHTTPの400へ変えることだけである。</p>
 */
final class CafeApi {

    private final ProgressStore progress;
    /** いま読み込まれている教材。{@code ApiHandler} が読み直すので、毎回引き直す。 */
    private final Supplier<Curriculum> curriculum;

    CafeApi(ProgressStore progress, Supplier<Curriculum> curriculum) {
        this.progress = progress;
        this.curriculum = curriculum;
    }

    /**
     * 制覇した章数・問題数・編IDを集計する。
     *
     * 短い章だけの先取りを有利にしないため、章数と問題数の両方をカフェへ渡し、
     * 編制覇レリックの解放判定のため制覇済みの編IDも併せて渡す。問題数の数え方は
     * {@link Curriculum#masteredTaskCount} にある（教材へ問題を足しても、報酬が下がらない）。
     */
    static ProgressStore.CafeLearningProgress learningProgress(
            ProgressStore progress, Curriculum c, Set<String> cleared) {
        int chapterCount = 0;
        for (Chapter chapter : c.chapters()) {
            if (c.isChapterCleared(chapter, cleared)) {
                chapterCount++;
            }
        }
        Set<String> clearedParts = new LinkedHashSet<>();
        for (CurriculumPart part : c.parts()) {
            if (!part.chapters().isEmpty()
                    && part.chapters().stream().allMatch(ch -> c.isChapterCleared(ch, cleared))) {
                clearedParts.add(part.id());
            }
        }
        return new ProgressStore.CafeLearningProgress(
                chapterCount, c.masteredTaskCount(cleared, progress.rewardedChapterIds()), clearedParts);
    }

    /** 報酬（コインと杯数、元の基本額、アイテムの発動）を画面へ渡す形にする。 */
    static Object awardJson(ProgressStore.CafeAward award) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("cash", award.cash());
        m.put("baseCash", award.baseCash());
        m.put("cups", award.cups());
        m.put("itemEvents", award.itemEvents());
        m.put("startCash", award.startCash());
        List<Object> steps = new ArrayList<>();
        for (ProgressStore.RewardStep step : award.steps()) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("name", step.name());
            row.put("times", step.times());
            row.put("cash", step.cash());
            row.put("event", step.event());
            steps.add(row);
        }
        m.put("steps", steps);
        return m;
    }

    Object purchaseUpgrade(Map<String, Object> body) {
        String id = ApiHandler.requireString(body, "id");
        Curriculum c = curriculum.get();
        Set<String> cleared = progress.clearedIds();
        ProgressStore.CafeLearningProgress cafeLearning = learningProgress(progress, c, cleared);
        ProgressStore.PurchaseResult purchase = progress.purchaseCafeUpgrade(id);
        if (!purchase.purchased()) {
            throw new BadRequest(purchase.error());
        }

        Map<String, Object> upgrade = new LinkedHashMap<>();
        upgrade.put("id", purchase.upgrade().id());
        upgrade.put("name", purchase.upgrade().name());
        upgrade.put("emoji", purchase.upgrade().emoji());
        upgrade.put("tier", purchase.upgrade().tier());
        upgrade.put("replacedName", purchase.replacedUpgrade() == null
                ? null : purchase.replacedUpgrade().name());

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("upgrade", upgrade);
        m.put("delta", Map.of("progress", progress.toClientJson(cafeLearning)));
        return m;
    }

    Object purchaseAutomation(Map<String, Object> body) {
        String id = ApiHandler.requireString(body, "id");
        Curriculum c = curriculum.get();
        ProgressStore.CafeLearningProgress cafeLearning =
                learningProgress(progress, c, progress.clearedIds());
        ProgressStore.AutomationPurchaseResult purchase = progress.purchaseCafeAutomation(id);
        if (!purchase.purchased()) {
            throw new BadRequest(purchase.error());
        }

        Map<String, Object> automation = new LinkedHashMap<>();
        automation.put("id", purchase.automation().id());
        automation.put("name", purchase.automation().name());
        automation.put("emoji", purchase.automation().emoji());
        automation.put("tier", purchase.automation().tier());
        automation.put("replacedName", purchase.replacedAutomation() == null
                ? null : purchase.replacedAutomation().name());

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("automation", automation);
        m.put("delta", Map.of("progress", progress.toClientJson(cafeLearning)));
        return m;
    }

    Object passiveSales(Map<String, Object> body, String action) {
        String sessionId = passiveSessionId(body);
        boolean away = Boolean.TRUE.equals(body.get("away"));
        Curriculum c = curriculum.get();
        ProgressStore.CafeLearningProgress cafeLearning =
                learningProgress(progress, c, progress.clearedIds());
        ProgressStore.PassiveSalesResult passive = switch (action) {
            case "start" -> progress.startCafePassiveSales(sessionId, cafeLearning);
            case "collect" -> progress.collectCafePassiveSales(sessionId, cafeLearning, away);
            case "stop" -> progress.stopCafePassiveSales(sessionId, cafeLearning, away);
            case "guest" -> progress.serveCafeGuest(sessionId, cafeLearning);
            default -> throw new IllegalArgumentException("unknown passive action: " + action);
        };

        Map<String, Object> passiveJson = new LinkedHashMap<>();
        passiveJson.put("cash", passive.cash());
        passiveJson.put("cashPerMinute", passive.cashPerMinute());
        passiveJson.put("active", passive.active());

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("passive", passiveJson);
        m.put("delta", Map.of("progress", progress.toClientJson(cafeLearning)));
        return m;
    }

    private static String passiveSessionId(Map<String, Object> body) {
        String sessionId = ApiHandler.requireString(body, "sessionId");
        if (sessionId.isBlank() || sessionId.length() > 100) {
            throw new BadRequest("自動売上のセッションIDが不正です");
        }
        return sessionId;
    }

    /** カフェへ入ったときに、離れていた間の売上を受け取る（残高には入金済みで、知らせるための内訳）。 */
    Object awaySales(Map<String, Object> body) {
        ProgressStore.CafeLearningProgress cafeLearning =
                learningProgress(progress, curriculum.get(), progress.clearedIds());
        ProgressStore.AwaySales away =
                progress.receiveAwaySales(passiveSessionId(body), cafeLearning);
        return Map.of(
                "away", Map.of("guests", away.guests(), "guestCash", away.guestCash(),
                        "autoCash", away.autoCash()),
                "delta", Map.of("progress", progress.toClientJson(cafeLearning)));
    }

    Object expand() {
        Curriculum c = curriculum.get();
        ProgressStore.CafeLearningProgress cafeLearning =
                learningProgress(progress, c, progress.clearedIds());
        ProgressStore.ExpansionResult expansion = progress.expandCafeNetwork();
        if (!expansion.expanded()) {
            throw new BadRequest(expansion.error());
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("previousStores", expansion.previousStores());
        result.put("addedStores", expansion.addedStores());
        result.put("storeCount", expansion.storeCount());
        result.put("cost", expansion.cost());

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("expansion", result);
        m.put("delta", Map.of("progress", progress.toClientJson(cafeLearning)));
        return m;
    }

    Object purchaseInvestment() {
        Curriculum c = curriculum.get();
        ProgressStore.CafeLearningProgress cafeLearning =
                learningProgress(progress, c, progress.clearedIds());
        ProgressStore.InvestmentPurchaseResult purchase = progress.purchaseCafeInvestment();
        if (!purchase.purchased()) {
            throw new BadRequest(purchase.error());
        }

        ProgressStore.CafeInvestment investment = purchase.investment();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("level", investment.level());
        result.put("name", investment.name());
        result.put("emoji", investment.emoji());
        result.put("cost", investment.cost());

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("investment", result);
        m.put("delta", Map.of("progress", progress.toClientJson(cafeLearning)));
        return m;
    }

    /** 全問制覇のあとの、次の店を着工する。 */
    Object startFrontier() {
        ProgressStore.FrontierResult result = progress.startCafeFrontier();
        if (!result.started()) {
            throw new BadRequest(result.error());
        }
        return Map.of("frontier", Map.of("level", result.level(), "name", result.name()),
                "delta", Map.of("progress", progress.toClientJson(
                        learningProgress(progress, curriculum.get(), progress.clearedIds()))));
    }

    Object purchaseItem(Map<String, Object> body) {
        String id = ApiHandler.requireString(body, "id");
        Curriculum c = curriculum.get();
        ProgressStore.CafeLearningProgress cafeLearning =
                learningProgress(progress, c, progress.clearedIds());
        ProgressStore.ItemPurchaseResult purchase = progress.purchaseCafeItem(id);
        if (!purchase.purchased()) {
            throw new BadRequest(purchase.error());
        }

        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", purchase.item().id());
        item.put("name", purchase.item().name());
        item.put("emoji", purchase.item().emoji());

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("item", item);
        m.put("delta", Map.of("progress", progress.toClientJson(cafeLearning)));
        return m;
    }

    /** 店の外の飾りを買って置く。 */
    Object purchaseDecor(Map<String, Object> body) {
        return decorResponse(progress.purchaseCafeDecor(ApiHandler.requireString(body, "id")));
    }

    /** 持っている飾りへ付け替える。id が空文字なら、その場所の物をしまう。 */
    Object placeDecor(Map<String, Object> body) {
        return decorResponse(progress.placeCafeDecor(
                ApiHandler.requireString(body, "slot"), ApiHandler.requireString(body, "id")));
    }

    private Object decorResponse(ProgressStore.DecorResult result) {
        if (!result.done()) {
            throw new BadRequest(result.error());
        }
        Map<String, Object> m = new LinkedHashMap<>();
        if (result.decor() != null) {
            m.put("decor", Map.of("id", result.decor().id(), "name", result.decor().name(),
                    "emoji", result.decor().emoji()));
        }
        m.put("delta", Map.of("progress", progress.toClientJson(
                learningProgress(progress, curriculum.get(), progress.clearedIds()))));
        return m;
    }

    /** 店の建物か設備の見た目を選ぶ。tier が0なら、いちばん新しい物にする。 */
    Object chooseLook(Map<String, Object> body) {
        String error = progress.chooseCafeLook(
                ApiHandler.requireString(body, "slot"), MiniJson.intOf(body, "tier", -1));
        if (error != null) {
            throw new BadRequest(error);
        }
        return Map.of("delta", Map.of("progress", progress.toClientJson(
                learningProgress(progress, curriculum.get(), progress.clearedIds()))));
    }

    Object markItemsSeen() {
        Curriculum c = curriculum.get();
        progress.markCafeItemsSeen();
        ProgressStore.CafeLearningProgress cafeLearning =
                learningProgress(progress, c, progress.clearedIds());
        return Map.of("delta", Map.of("progress", progress.toClientJson(cafeLearning)));
    }
}
