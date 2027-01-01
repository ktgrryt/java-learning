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
        // TODO: 1. 文章を受け取り、Order を返すメソッド extract を宣言する（@SystemMessage と @UserMessage を付ける）
    }

    private final Extractor extractor;
    private final Menu menu;

    public OrderReader(ChatModel model, Menu menu) {
        this.extractor = AiServices.create(Extractor.class, model);
        this.menu = menu;
    }

    public Optional<Order> read(String text) {
        // TODO: 2. extractor で読み取る。決まった形で返らなければ、空を返す
        // TODO: 3. 値を確かめる（null でないか、メニューにある商品か、サイズがあるか、個数が1〜20か）。だめなら空を返す
        return Optional.empty();   // 仮の値。書けたら消す
    }
}
