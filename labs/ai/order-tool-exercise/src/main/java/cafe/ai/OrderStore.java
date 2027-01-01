package cafe.ai;

import java.util.List;
import java.util.Optional;

/** 注文の置き場所。 */
public class OrderStore {
    private final List<CafeOrder> orders = List.of(
            new CafeOrder(1, "yamada", "ラテ", "準備中"),
            new CafeOrder(2, "sato", "紅茶", "受け取り待ち"));

    public Optional<CafeOrder> findById(long id) {
        return orders.stream().filter(order -> order.id() == id).findFirst();
    }
}
