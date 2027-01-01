package cafe.order;

import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrderService {
    private final OrderRepository orders;

    public OrderService(OrderRepository orders) {
        this.orders = orders;
    }

    /** 1件を支払い済みにする。 */
    @Transactional
    public void pay(Long id) {
        find(id).pay();
    }

    /** 全部を支払い済みにする。1件でも失敗したら、全部を元に戻す。 */
    // TODO 1: 呼んでも、1件も支払い済みにならない
    public void payAll(List<Long> ids) {
        for (Long id : ids) {
            pay(id);
        }
    }

    /** 全部を取り消す。1件でも発送済みがあれば、全部を元に戻す。 */
    // TODO 2: 発送済みがあっても、その手前の注文が取り消されてしまう
    @Transactional
    public void cancelAll(List<Long> ids) throws CancelRejectedException {
        for (Long id : ids) {
            CafeOrder order = find(id);
            if (order.getStatus() == OrderStatus.SHIPPED) {
                throw new CancelRejectedException(id);
            }
            order.cancel();
        }
    }

    private CafeOrder find(Long id) {
        return orders.findById(id).orElseThrow(() -> new OrderNotFoundException(id));
    }
}
