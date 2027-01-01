package cafe.order;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * 要件を固定する参照専用のテスト。
 *
 * <p>確定したかどうかを見るので、テストの側には @Transactional を付けない。付けると、Serviceが
 * 自分でトランザクションを始めなくても、テストのトランザクションの中で動いてしまう。
 */
@SpringBootTest
class OrderServiceTest {
    @Autowired
    OrderService service;

    @Autowired
    OrderRepository orders;

    @BeforeEach
    void setUp() {
        orders.deleteAll();
        orders.saveAll(List.of(new CafeOrder(1L, OrderStatus.NEW), new CafeOrder(2L, OrderStatus.NEW),
                new CafeOrder(3L, OrderStatus.SHIPPED)));
    }

    private OrderStatus statusOf(long id) {
        return orders.findById(id).orElseThrow().getStatus();
    }

    @Test
    void paySavesOneOrder() {
        service.pay(1L);
        assertEquals(OrderStatus.PAID, statusOf(1));
        assertEquals(OrderStatus.NEW, statusOf(2));
    }

    @Test
    void payAllSavesEveryOrder() {
        service.payAll(List.of(1L, 2L));
        assertEquals(OrderStatus.PAID, statusOf(1), "注文1が支払い済みになっていません");
        assertEquals(OrderStatus.PAID, statusOf(2), "注文2が支払い済みになっていません");
    }

    @Test
    void payAllRollsBackWhenAnOrderIsMissing() {
        assertThrows(OrderNotFoundException.class, () -> service.payAll(List.of(1L, 99L, 2L)));
        assertEquals(OrderStatus.NEW, statusOf(1), "失敗したのに、注文1だけが支払い済みです");
        assertEquals(OrderStatus.NEW, statusOf(2));
    }

    @Test
    void cancelAllSavesEveryOrder() throws CancelRejectedException {
        service.cancelAll(List.of(1L, 2L));
        assertEquals(OrderStatus.CANCELLED, statusOf(1));
        assertEquals(OrderStatus.CANCELLED, statusOf(2));
    }

    @Test
    void cancelAllRollsBackWhenAnOrderIsShipped() {
        assertThrows(CancelRejectedException.class, () -> service.cancelAll(List.of(1L, 3L, 2L)));
        assertEquals(OrderStatus.NEW, statusOf(1), "失敗したのに、注文1だけが取り消されています");
        assertEquals(OrderStatus.SHIPPED, statusOf(3));
        assertEquals(OrderStatus.NEW, statusOf(2));
    }
}
