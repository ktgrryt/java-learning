package cafe.ai;

import dev.langchain4j.invocation.InvocationParameters;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.service.AiServices;
import dev.langchain4j.service.UserMessage;
import dev.langchain4j.service.tool.ToolErrorHandlerResult;

/** ログインした人の、注文の問い合わせに答える。 */
public class OrderAssistant {
    interface Chat {
        String answer(@UserMessage String question, InvocationParameters parameters);
    }

    private final Chat chat;

    public OrderAssistant(ChatModel model, OrderStore orders) {
        this.chat = AiServices.builder(Chat.class)
                .chatModel(model)
                .tools(new OrderTools(orders))
                .maxToolCallingRoundTrips(5)
                .toolExecutionErrorHandler((error, context) ->
                        ToolErrorHandlerResult.text("今は調べられません"))
                .build();
    }

    /** loginUser は、認証が済んだ人の名前。 */
    public String ask(String loginUser, String question) {
        return chat.answer(question, InvocationParameters.from("customer", loginUser));
    }
}
