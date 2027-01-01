package cafe.security;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/** 練習用の注文の置き場所。DBの代わりにMapへ持つ。 */
@Component
public class OrderStore {
    private final Map<Long, CafeOrder> orders = new ConcurrentHashMap<>(Map.of(
            1L, new CafeOrder(1, "yamada", "coffee"),
            2L, new CafeOrder(2, "sato", "tea"),
            3L, new CafeOrder(3, "yamada", "cake")));

    public Optional<CafeOrder> findById(long id) {
        return Optional.ofNullable(orders.get(id));
    }

    public Optional<CafeOrder> findByIdAndOwner(long id, String owner) {
        return findById(id).filter(order -> order.owner().equals(owner));
    }

    /** その人の注文を、番号の小さい順に返す。 */
    public List<CafeOrder> findByOwner(String owner) {
        return orders.values().stream()
                .filter(order -> order.owner().equals(owner))
                .sorted(java.util.Comparator.comparingLong(CafeOrder::id))
                .toList();
    }

    public void delete(long id) {
        orders.remove(id);
    }
}
