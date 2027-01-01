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
        // TODO: 1. 口コミが空白だけなら、モデルを呼ばずに "" を返す
        // TODO: 2. 指示は SystemMessage、口コミは UserMessage に分け、出力の上限を300トークンにする
        // TODO: 3. 使ったトークン数を usage に足す
        // TODO: 4. 最後まで書けていなければ IllegalStateException を投げる
        return model.chat(INSTRUCTION + "\n" + review);
    }
}
