package cafe.ai;

import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.service.AiServices;
import dev.langchain4j.service.SystemMessage;

/** 注文の問い合わせに答える。 */
public class OrderAssistant {
    interface Chat {
        @SystemMessage("カフェの問い合わせ係です。注文の状態は、必ずツールで調べて答えてください。")
        String answer(String question);
    }

    private final Chat chat;

    public OrderAssistant(ChatModel model, OrderStore orders) {
        this.chat = AiServices.builder(Chat.class)
                .chatModel(model)
                .tools(new OrderTools(orders))
                .maxToolCallingRoundTrips(5)
                .build();
    }

    public String ask(String question) {
        return chat.answer(question);
    }
}
