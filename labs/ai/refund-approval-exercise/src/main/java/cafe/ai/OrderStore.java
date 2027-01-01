package cafe.ai;

import java.util.List;
import java.util.Optional;

/** 注文の置き場所。 */
public class OrderStore {
    private final List<CafeOrder> orders = List.of(
            new CafeOrder(1, "yamada", "ラテ", 480),
            new CafeOrder(2, "sato", "紅茶", 400));

    public Optional<CafeOrder> findByIdAndCustomer(long id, String customer) {
        return orders.stream()
                .filter(order -> order.id() == id && order.customer().equals(customer))
                .findFirst();
    }
}
