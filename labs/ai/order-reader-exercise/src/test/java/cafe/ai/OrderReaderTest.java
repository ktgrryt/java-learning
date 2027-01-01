package cafe.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.langchain4j.data.message.SystemMessage;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** 要件を固定する参照専用のテスト。 */
class OrderReaderTest {
    private static Optional<Order> readWhenModelSays(String reply) {
        return new OrderReader(ScriptedModel.saying(reply), new Menu()).read("ラテのMを2つください");
    }

    @Test
    void readsAnOrder() {
        assertEquals(Optional.of(new Order("ラテ", Order.Size.M, 2)),
                readWhenModelSays("""
                        {"item": "ラテ", "size": "M", "count": 2}"""));
    }

    @Test
    void sendsInstructionAndText() {
        ScriptedModel model = ScriptedModel.saying("""
                {"item": "ラテ", "size": "M", "count": 2}""");
        new OrderReader(model, new Menu()).read("ラテのMを2つください");
        assertTrue(model.requests.get(0).messages().get(0) instanceof SystemMessage,
                "指示は @SystemMessage で渡します");
        assertTrue(model.sent(0).contains("ラテのMを2つください"), "お客さまの文章が渡っていません");
    }

    @Test
    void sentenceInsteadOfJson() {
        assertEquals(Optional.empty(), readWhenModelSays("申し訳ありませんが、注文を読み取れませんでした。"));
    }

    @Test
    void nullReply() {
        assertEquals(Optional.empty(), readWhenModelSays("null"), "null とだけ返ると、読み取った結果も null です");
    }

    @Test
    void unknownSize() {
        assertEquals(Optional.empty(), readWhenModelSays("""
                {"item": "ラテ", "size": "XL", "count": 2}"""));
    }

    @Test
    void missingSize() {
        assertEquals(Optional.empty(), readWhenModelSays("""
                {"item": "ラテ", "count": 2}"""));
    }

    @Test
    void missingCount() {
        assertEquals(Optional.empty(), readWhenModelSays("""
                {"item": "ラテ", "size": "M"}"""), "個数が無いと、0個の注文になります");
    }

    @Test
    void itemNotOnTheMenu() {
        assertEquals(Optional.empty(), readWhenModelSays("""
                {"item": "カプチーノ", "size": "M", "count": 1}"""));
    }

    @ParameterizedTest
    @ValueSource(ints = {-1, 0, 21, 2000})
    void countOutOfRange(int count) {
        assertEquals(Optional.empty(), readWhenModelSays("""
                {"item": "ラテ", "size": "M", "count": %d}""".formatted(count)));
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 20})
    void countAtTheEdge(int count) {
        assertTrue(readWhenModelSays("""
                {"item": "ラテ", "size": "M", "count": %d}""".formatted(count)).isPresent());
    }

    @Test
    void outageIsNotHidden() {
        ChatModel down = new ChatModel() {
            @Override
            public ChatResponse doChat(ChatRequest request) {
                throw new IllegalStateException("モデルに接続できません");
            }
        };
        assertThrows(IllegalStateException.class, () -> new OrderReader(down, new Menu()).read("ラテ"),
                "接続の失敗まで「読み取れない注文」にすると、障害に気付けません");
    }
}
