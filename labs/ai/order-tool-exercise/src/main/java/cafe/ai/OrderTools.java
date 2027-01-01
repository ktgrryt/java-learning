package cafe.ai;

import dev.langchain4j.agent.tool.P;
import dev.langchain4j.agent.tool.Tool;

/** モデルに使わせる道具。 */
public class OrderTools {
    private final OrderStore orders;

    public OrderTools(OrderStore orders) {
        this.orders = orders;
    }

    // TODO: 1. モデルから呼べるようにする。何ができるかの説明と、引数の説明を付ける
    public String orderStatus(long orderId) {
        // TODO: 2. 注文があれば「ラテ: 準備中」の形、無ければ「注文 99 は見つかりません」の形で返す
        return "";   // 仮の値。書けたら消す
    }
}
