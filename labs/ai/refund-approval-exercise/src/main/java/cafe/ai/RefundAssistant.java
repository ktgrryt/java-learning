package cafe.ai;

import dev.langchain4j.invocation.InvocationParameters;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.service.AiServices;
import dev.langchain4j.service.SystemMessage;
import dev.langchain4j.service.UserMessage;

/** 返金の相談を受ける。 */
public class RefundAssistant {
    interface Chat {
        @SystemMessage("カフェの返金係です。返金してよいのは、商品に問題があったときだけです。")
        String answer(@UserMessage String question, InvocationParameters parameters);
    }

    private final Chat chat;

    public RefundAssistant(ChatModel model, RefundTools tools) {
        this.chat = AiServices.builder(Chat.class)
                .chatModel(model)
                .tools(tools)
                .maxToolCallingRoundTrips(5)
                .build();
    }

    public String ask(String loginUser, String question) {
        return chat.answer(question, InvocationParameters.from("customer", loginUser));
    }
}
