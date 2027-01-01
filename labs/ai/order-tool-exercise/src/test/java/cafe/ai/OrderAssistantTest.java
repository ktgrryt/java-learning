package cafe.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.langchain4j.agent.tool.ToolSpecification;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.data.message.ToolExecutionResultMessage;
import java.util.List;
import org.junit.jupiter.api.Test;

/** 要件を固定する参照専用のテスト。 */
class OrderAssistantTest {
    private static ScriptedModel askAbout(long orderId) {
        ScriptedModel model = new ScriptedModel(
                ScriptedModel.call("orderStatus", "{\"orderId\": " + orderId + "}"),
                AiMessage.from("お調べしました。"));
        assertEquals("お調べしました。",
                new OrderAssistant(model, new OrderStore()).ask("注文" + orderId + "はどうなっていますか"));
        return model;
    }

    /** 2回目の要求の最後に入っている、ツールの結果。 */
    private static String toolResult(ScriptedModel model) {
        List<ChatMessage> messages = model.requests.get(1).messages();
        return ((ToolExecutionResultMessage) messages.get(messages.size() - 1)).text();
    }

    @Test
    void modelSeesTheTool() {
        ScriptedModel model = ScriptedModel.saying("こんにちは");
        new OrderAssistant(model, new OrderStore()).ask("こんにちは");

        List<ToolSpecification> tools = model.requests.get(0).toolSpecifications();
        assertEquals(1, tools.size(), "モデルに渡るツールは1つです");
        assertEquals("orderStatus", tools.get(0).name());
        assertNotNull(tools.get(0).description(), "何ができるツールか、説明を付けてください");
        assertFalse(tools.get(0).description().isBlank(), "何ができるツールか、説明を付けてください");
        assertNotNull(tools.get(0).parameters().properties().get("orderId").description(),
                "引数にも @P で説明を付けてください");
    }

    @Test
    void resultGoesBackToTheModel() {
        assertEquals("ラテ: 準備中", toolResult(askAbout(1)));
        assertEquals("紅茶: 受け取り待ち", toolResult(askAbout(2)));
    }

    @Test
    void missingOrderIsExplained() {
        assertEquals("注文 99 は見つかりません", toolResult(askAbout(99)));
    }

    @Test
    void endlessCallsAreStopped() {
        ScriptedModel model = new ScriptedModel(ScriptedModel.call("orderStatus", "{\"orderId\": 1}"));
        assertThrows(RuntimeException.class,
                () -> new OrderAssistant(model, new OrderStore()).ask("くり返し"));
        assertTrue(model.requests.size() <= 6, "モデルを " + model.requests.size() + " 回も呼びました");
    }
}
