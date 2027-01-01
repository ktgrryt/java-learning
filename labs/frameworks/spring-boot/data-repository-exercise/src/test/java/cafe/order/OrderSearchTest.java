package cafe.order;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import java.time.LocalDate;
import java.util.List;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.context.annotation.Import;

/** 要件を固定する参照専用のテスト。DBの部分だけを起動する。 */
@DataJpaTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
@Import(OrderSearch.class)
class OrderSearchTest {
    @Autowired
    OrderSearch search;

    @Autowired
    EntityManager em;

    @Autowired
    EntityManagerFactory factory;

    Statistics statistics;

    @BeforeEach
    void setUp() {
        add("山田", OrderStatus.PAID, 1200, 1);
        add("佐藤", OrderStatus.NEW, 500, 3);
        add("山田", OrderStatus.NEW, 800, 5);
        add("佐藤", OrderStatus.PAID, 900, 5);
        add("山田", OrderStatus.PAID, 300, 5);
        add("鈴木", OrderStatus.PAID, 1000, 2);
        add("山田", OrderStatus.CANCELLED, 700, 4);
        for (int i = 1; i <= 6; i++) {
            add("田中", OrderStatus.CANCELLED, i * 10, 6);
        }
        em.flush();
        em.clear();
        statistics = factory.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
    }

    private void add(String customer, OrderStatus status, int total, int day) {
        em.persist(new CafeOrder(customer, status, total, LocalDate.of(2026, 4, day)));
    }

    private static List<Integer> totals(List<CafeOrder> orders) {
        return orders.stream().map(CafeOrder::getTotal).toList();
    }

    @Test
    void statusIsFilteredInIdOrder() {
        assertEquals(List.of(1200, 900, 300, 1000), totals(search.withStatus(OrderStatus.PAID)));
        assertEquals(List.of(500, 800), totals(search.withStatus(OrderStatus.NEW)));
        assertEquals(List.of(), search.withStatus(OrderStatus.SHIPPED));
    }

    @Test
    void filteringIsDoneByTheDatabase() {
        search.withStatus(OrderStatus.NEW);
        assertEquals(2, statistics.getEntityLoadCount(),
                "NEW の注文は2件です。全部を読んでからJavaで絞っていませんか");
    }

    @Test
    void latestOrdersComeFirst() {
        assertEquals(List.of(300, 800, 700), totals(search.latestOf("山田", 3)));
        assertEquals(List.of(900), totals(search.latestOf("佐藤", 1)));
        assertEquals(List.of(1000), totals(search.latestOf("鈴木", 10)));
    }

    @Test
    void sameDayOrdersAreInDescendingIdOrder() {
        assertEquals(List.of(60, 50), totals(search.latestOf("田中", 2)));
        assertEquals(List.of(60, 50, 40, 30, 20, 10), totals(search.latestOf("田中", 6)));
    }

    @Test
    void onlyRequestedNumberIsLoaded() {
        search.latestOf("山田", 2);
        assertEquals(2, statistics.getEntityLoadCount(),
                "2件だけを読むはずです。全部を読んでからJavaで減らしていませんか");
    }

    @Test
    void totalsAreGroupedByCustomer() {
        assertEquals(List.of(new CustomerTotal("山田", 1500), new CustomerTotal("鈴木", 1000),
                new CustomerTotal("佐藤", 900)), search.totals(OrderStatus.PAID));
        assertTrue(search.totals(OrderStatus.SHIPPED).isEmpty());
    }

    @Test
    void totalsAreCalculatedByTheDatabase() {
        search.totals(OrderStatus.PAID);
        assertEquals(0, statistics.getEntityLoadCount(),
                "合計はDBに計算させます。注文を読み込んで、Javaで足していませんか");
    }
}
