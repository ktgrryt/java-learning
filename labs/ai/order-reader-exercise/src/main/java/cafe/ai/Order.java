package cafe.ai;

import dev.langchain4j.model.output.structured.Description;

/** 読み取った注文。モデルには、この形で返すよう頼む。 */
public record Order(
        @Description("商品の名前。サイズや個数は含めない") String item,
        Size size,
        @Description("個数") int count) {

    public enum Size { S, M, L }
}
