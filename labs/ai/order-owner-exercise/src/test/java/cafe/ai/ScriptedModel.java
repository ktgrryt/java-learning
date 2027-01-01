package cafe.ai;

import dev.langchain4j.agent.tool.ToolExecutionRequest;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.output.FinishReason;
import dev.langchain4j.model.output.TokenUsage;
import java.util.ArrayList;
import java.util.List;

/**
 * 決めておいた返事を順に返す、偽のモデル。受け取った要求は requests に残る。
 * 返事を使い切ったら、最後の返事を繰り返す。
 */
class ScriptedModel implements ChatModel {
    final List<ChatRequest> requests = new ArrayList<>();
    private final List<AiMessage> replies;
    FinishReason finishReason = FinishReason.STOP;

    ScriptedModel(AiMessage... replies) {
        this.replies = List.of(replies);
    }

    static ScriptedModel saying(String text) {
        return new ScriptedModel(AiMessage.from(text));
    }

    /** モデルが「このツールを、この引数で呼んで」と頼む返事。 */
    static AiMessage call(String tool, String jsonArguments) {
        return AiMessage.from(ToolExecutionRequest.builder()
                .id("call-1").name(tool).arguments(jsonArguments).build());
    }

    @Override
    public ChatResponse doChat(ChatRequest request) {
        requests.add(request);
        AiMessage reply = replies.get(Math.min(requests.size(), replies.size()) - 1);
        return ChatResponse.builder()
                .aiMessage(reply)
                .finishReason(reply.hasToolExecutionRequests() ? FinishReason.TOOL_EXECUTION : finishReason)
                .tokenUsage(new TokenUsage(120, 30))
                .build();
    }

    /** n回目の要求に入っていた文章を、全部つなげたもの。 */
    String sent(int n) {
        return requests.get(n).messages().toString();
    }
}
