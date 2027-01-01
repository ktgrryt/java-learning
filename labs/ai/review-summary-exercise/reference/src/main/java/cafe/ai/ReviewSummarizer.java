package cafe.ai;

import dev.langchain4j.data.message.SystemMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.output.FinishReason;

/** お客さまの口コミを、店長が読む1文にまとめる。 */
public class ReviewSummarizer {
    static final String INSTRUCTION = "口コミを、店長が読む1文に要約してください。口コミに無いことは足さないでください。";

    private final ChatModel model;
    private final UsageLog usage;

    public ReviewSummarizer(ChatModel model, UsageLog usage) {
        this.model = model;
        this.usage = usage;
    }

    public String summarize(String review) {
        if (review.isBlank()) {
            return "";
        }
        ChatRequest request = ChatRequest.builder()
                .messages(SystemMessage.from(INSTRUCTION), UserMessage.from(review))
                .maxOutputTokens(300)
                .build();
        ChatResponse response = model.chat(request);
        usage.add(response.tokenUsage());
        if (response.finishReason() != FinishReason.STOP) {
            throw new IllegalStateException("要約が途中で終わりました: " + response.finishReason());
        }
        return response.aiMessage().text();
    }
}
