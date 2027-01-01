package cafe.ai;

import dev.langchain4j.agent.tool.P;
import dev.langchain4j.agent.tool.Tool;
import dev.langchain4j.invocation.InvocationParameters;
import java.util.Optional;

/** モデルに使わせる道具。 */
public class RefundTools {
    private final OrderStore orders;
    private final RefundDesk desk;

    public RefundTools(OrderStore orders, RefundDesk desk) {
        this.orders = orders;
        this.desk = desk;
    }

    @Tool("注文の代金を返金する")
    public String refund(@P("注文番号") long orderId, @P("返金する金額（円）") int amount,
                         InvocationParameters parameters) {
        desk.payBack(orderId, amount);
        return "返金しました";
    }
}
