package cafe.order;

import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class OrderSearch {
    private final OrderRepository orders;

    public OrderSearch(OrderRepository orders) {
        this.orders = orders;
    }

    /** その状態の注文を、番号（id）の小さい順に返す。 */
    public List<CafeOrder> withStatus(OrderStatus status) {
        throw new UnsupportedOperationException("TODO 3");
    }

    /** その顧客の注文を、新しい日付から size 件だけ返す。同じ日なら番号の大きいほうが先。 */
    public List<CafeOrder> latestOf(String customer, int size) {
        throw new UnsupportedOperationException("TODO 4");
    }

    /** その状態の注文の合計金額を、顧客ごとに、多い順で返す。 */
    public List<CustomerTotal> totals(OrderStatus status) {
        throw new UnsupportedOperationException("TODO 5");
    }
}
