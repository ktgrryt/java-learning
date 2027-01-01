package cafe.ai;

import dev.langchain4j.agent.tool.P;
import dev.langchain4j.agent.tool.Tool;
import dev.langchain4j.invocation.InvocationParameters;

/** モデルに使わせる道具。 */
public class OrderTools {
    private final OrderStore orders;

    public OrderTools(OrderStore orders) {
        this.orders = orders;
    }

    @Tool("利用者の注文の、商品と今の状態を調べる")
    public String orderStatus(@P("注文番号") long orderId, InvocationParameters parameters) {
        String customer = parameters.get("customer");
        return orders.findByIdAndCustomer(orderId, customer)
                .map(order -> order.item() + ": " + order.status())
                .orElse("注文 " + orderId + " は見つかりません");
    }
}
