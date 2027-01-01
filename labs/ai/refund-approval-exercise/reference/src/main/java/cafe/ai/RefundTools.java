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

    @Tool("注文の返金を申請する。返金されるのは、店員が承認したあと")
    public String requestRefund(@P("注文番号") long orderId, InvocationParameters parameters) {
        String customer = parameters.get("customer");
        Optional<CafeOrder> order = orders.findByIdAndCustomer(orderId, customer);
        if (order.isEmpty()) {
            return "注文 " + orderId + " は見つかりません";
        }
        boolean accepted = desk.request(orderId, order.get().price());
        return accepted ? "申請しました。店員が確認します" : "すでに受け付けています";
    }
}
