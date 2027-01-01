package cafe.ai;

import dev.langchain4j.model.output.TokenUsage;

/** 使ったトークン数の合計。請求はこの数で決まる。 */
public class UsageLog {
    private TokenUsage total = new TokenUsage(0, 0);

    public void add(TokenUsage usage) {
        total = total.add(usage);
    }

    public int totalTokens() {
        return total.totalTokenCount();
    }
}
