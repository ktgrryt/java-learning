package cafe.ai;

import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.service.AiServices;
import dev.langchain4j.service.SystemMessage;
import dev.langchain4j.service.UserMessage;
import dev.langchain4j.service.output.OutputParsingException;
import java.util.Optional;

/** お客さまの文章から、注文を読み取る。自信を持って使えないときは空を返し、店員が確かめる。 */
public class OrderReader {

    interface Extractor {
        @SystemMessage("お客さまの文章から、注文を1つ読み取ってください。書かれていない値を推測しないでください。")
        Order extract(@UserMessage String text);
    }

    private final Extractor extractor;
    private final Menu menu;

    public OrderReader(ChatModel model, Menu menu) {
        this.extractor = AiServices.create(Extractor.class, model);
        this.menu = menu;
    }

    public Optional<Order> read(String text) {
        Order order;
        try {
            order = extractor.extract(text);
        } catch (OutputParsingException e) {
            return Optional.empty();
        }
        boolean valid = order != null
                && menu.has(order.item())
                && order.size() != null
                && order.count() >= 1 && order.count() <= 20;
        return valid ? Optional.of(order) : Optional.empty();
    }
}
