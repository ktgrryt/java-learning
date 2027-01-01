package cafe.ai;

import java.util.List;
import java.util.Optional;

/** 注文の置き場所。 */
public class OrderStore {
    private final List<CafeOrder> orders = List.of(
            new CafeOrder(1, "yamada", "ラテ", "準備中"),
            new CafeOrder(2, "sato", "紅茶", "受け取り待ち"));
    private boolean broken;

    public Optional<CafeOrder> findByIdAndCustomer(long id, String customer) {
        if (broken) {
            throw new IllegalStateException("接続できません: jdbc:postgresql://db01.internal/cafe user=cafe_app");
        }
        return orders.stream()
                .filter(order -> order.id() == id && order.customer().equals(customer))
                .findFirst();
    }

    /** テスト用。DBが落ちた状態にする。 */
    void breakDown() {
        broken = true;
    }
}
