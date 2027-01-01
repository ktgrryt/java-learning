package cafe.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.langchain4j.data.document.Metadata;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.store.embedding.inmemory.InMemoryEmbeddingStore;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** 要件を固定する参照専用のテスト。 */
class ManualAssistantTest {
    private static final Set<String> CUSTOMER = Set.of("public");
    private static final Set<String> STAFF = Set.of("public", "staff");

    private final KeywordEmbeddings embeddings = new KeywordEmbeddings();
    private final InMemoryEmbeddingStore<TextSegment> store = new InMemoryEmbeddingStore<>();
    private final ScriptedModel model = ScriptedModel.saying("お答えします。");

    @BeforeEach
    void loadManual() {
        add("返品は、買ってから7日以内に受け付けます。", "返品.md", "public");
        add("営業は、朝8時から夜8時までです。", "営業時間.md", "public");
        add("ラテの原価は、1杯80円です。", "原価表.md", "staff");
    }

    private void add(String text, String source, String audience) {
        TextSegment segment = TextSegment.from(text, Metadata.from(Map.of("source", source, "audience", audience)));
        store.add(embeddings.embed(segment).content(), segment);
    }

    private String ask(String question, Set<String> audiences) {
        return new ManualAssistant(model, embeddings, store).answer(question, audiences);
    }

    @Test
    void answersWithSource() {
        assertEquals("お答えします。\n出典: 返品.md", ask("返品はできますか", CUSTOMER));
        assertTrue(model.sent(0).contains("7日以内"), "見つけた文章を、モデルに渡してください");
    }

    @Test
    void unrelatedTextIsNotSent() {
        ask("返品はできますか", STAFF);
        assertFalse(model.sent(0).contains("朝8時"), "近くない文章まで渡しています");
    }

    @Test
    void customerNeverSeesStaffDocument() {
        assertEquals(ManualAssistant.NOT_FOUND, ask("原価はいくら？", CUSTOMER));
        assertTrue(model.requests.isEmpty(), "客に見せられない資料だけが近いときは、モデルを呼びません");
    }

    @Test
    void staffCanReadStaffDocument() {
        assertEquals("お答えします。\n出典: 原価表.md", ask("原価はいくら？", STAFF));
    }

    @Test
    void unknownTopicDoesNotCallTheModel() {
        assertEquals(ManualAssistant.NOT_FOUND, ask("駐車場はありますか", STAFF));
        assertTrue(model.requests.isEmpty(), "根拠が無いまま、モデルに答えさせています");
    }

    @Test
    void twoSources() {
        add("返品の受付は、レジで行います。", "レジ.md", "public");
        String reply = ask("返品はできますか", CUSTOMER);
        assertTrue(reply.contains("返品.md") && reply.contains(", ") && reply.contains("レジ.md"), reply);
    }

    @Test
    void sameSourceIsShownOnce() {
        add("返品には、レシートが要ります。", "返品.md", "public");
        assertEquals("お答えします。\n出典: 返品.md", ask("返品はできますか", CUSTOMER));
    }
}
