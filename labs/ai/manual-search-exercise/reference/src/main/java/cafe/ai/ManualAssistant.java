package cafe.ai;

import static dev.langchain4j.store.embedding.filter.MetadataFilterBuilder.metadataKey;

import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.data.message.SystemMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.store.embedding.EmbeddingMatch;
import dev.langchain4j.store.embedding.EmbeddingSearchRequest;
import dev.langchain4j.store.embedding.EmbeddingStore;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** お店のマニュアルを根拠にして、質問に答える。 */
public class ManualAssistant {
    static final String NOT_FOUND = "マニュアルに見当たりません。店長に確認してください。";

    private final ChatModel model;
    private final EmbeddingModel embeddings;
    private final EmbeddingStore<TextSegment> store;

    public ManualAssistant(ChatModel model, EmbeddingModel embeddings, EmbeddingStore<TextSegment> store) {
        this.model = model;
        this.embeddings = embeddings;
        this.store = store;
    }

    /** audiences は、質問した人が読んでよい区分。例: 客なら {"public"}、店員なら {"public", "staff"}。 */
    public String answer(String question, Set<String> audiences) {
        Embedding query = embeddings.embed(question).content();
        EmbeddingSearchRequest search = EmbeddingSearchRequest.builder()
                .queryEmbedding(query)
                .maxResults(2)
                .filter(metadataKey("audience").isIn(audiences))
                .minScore(0.8)
                .build();
        List<EmbeddingMatch<TextSegment>> found = store.search(search).matches();
        if (found.isEmpty()) {
            return NOT_FOUND;
        }

        String manual = found.stream()
                .map(match -> match.embedded().text())
                .collect(Collectors.joining("\n"));
        String reply = model.chat(
                SystemMessage.from("次のマニュアルだけを根拠に答えてください。\n" + manual),
                UserMessage.from(question)).aiMessage().text();
        String sources = found.stream()
                .map(match -> match.embedded().metadata().getString("source"))
                .distinct()
                .collect(Collectors.joining(", "));
        return reply + "\n出典: " + sources;
    }
}
