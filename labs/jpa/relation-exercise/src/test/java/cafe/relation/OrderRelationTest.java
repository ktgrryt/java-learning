package cafe.relation;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.Persistence;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;

/** 参照専用。1つのテストごとに、空のデータベースを作り直します。 */
class OrderRelationTest {

    private EntityManagerFactory factory;

    @BeforeEach
    void open() throws SQLException {
        String url = "jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1";
        try (Connection connection = DriverManager.getConnection(url, "sa", "");
             Statement statement = connection.createStatement()) {
            statement.execute("RUNSCRIPT FROM 'classpath:schema.sql'");
        }
        factory = Persistence.createEntityManagerFactory("cafe",
                Map.of("jakarta.persistence.jdbc.url", url));
    }

    @AfterEach
    void close() {
        if (factory != null) {
            factory.close();
        }
    }

    @Test
    @DisplayName("addItem は、注文と明細の両側をそろえる")
    void addItemKeepsBothSides() {
        CafeOrder order = new CafeOrder("山田");
        OrderItem latte = new OrderItem("ラテ", 2);
        order.addItem(latte);

        assertEquals(List.of(latte), order.getItems(), "注文の一覧に、明細が入っていません");
        assertSame(order, latte.getOrder(), "明細が、注文を覚えていません");
    }

    @Test
    @DisplayName("注文だけを保存すれば、明細も order_id 付きで保存される")
    void savingOrderSavesItems() {
        long id = saveOrder();

        assertEquals(2, countItems(id), "この注文の番号が入った明細の行数が違います");
    }

    @Test
    @DisplayName("保存した注文を読み直すと、明細をたどれる")
    void itemsAreReadable() {
        long id = saveOrder();

        int total = inTransaction(em -> em.find(CafeOrder.class, id).getItems().stream()
                .mapToInt(OrderItem::getQuantity).sum());
        assertEquals(3, total, "読み直した明細の個数の合計が違います");
    }

    @Test
    @DisplayName("明細だけを読んだときは、注文をまだ読まない")
    void orderIsLazy() {
        long id = saveOrder();

        inTransaction(em -> {
            List<OrderItem> lattes = em.createQuery(
                            "SELECT i FROM OrderItem i WHERE i.name = 'ラテ'", OrderItem.class)
                    .getResultList();
            assertEquals(1, lattes.size(), "保存されたラテの明細の数が違います");
            OrderItem item = lattes.get(0);
            assertNotNull(item.getOrder(), "明細から注文をたどれません");
            assertFalse(factory.getPersistenceUnitUtil().isLoaded(item, "order"),
                    "明細を読んだだけで、注文まで読んでいます");
            assertEquals("山田", item.getOrder().getCustomer());
            assertEquals(id, item.getOrder().getId());
            return null;
        });
    }

    @Test
    @DisplayName("removeItem で外した明細は、行も消える")
    void removedItemIsDeleted() {
        long id = saveOrder();

        inTransaction(em -> {
            CafeOrder order = em.find(CafeOrder.class, id);
            OrderItem latte = order.getItems().stream()
                    .filter(item -> item.getName().equals("ラテ")).findFirst()
                    .orElseThrow(() -> new AssertionError("読み直した注文に、ラテの明細がありません"));
            order.removeItem(latte);
            assertNull(latte.getOrder(), "外した明細が、注文を覚えたままです");
            return null;
        });
        assertEquals(1, countItems(id), "外した明細の行が残っています");
    }

    @Test
    @DisplayName("注文を消すと、その明細だけが消える")
    void deletingOrderDeletesItsItems() {
        long first = saveOrder();
        long second = saveOrder();

        inTransaction(em -> {
            em.remove(em.find(CafeOrder.class, first));
            return null;
        });
        assertEquals(0, countItems(first), "消した注文の明細が残っています");
        assertEquals(2, countItems(second), "ほかの注文の明細まで変わっています");
    }

    /** ラテ2個とケーキ1個の注文を、注文だけ persist して、その番号を返す。 */
    private long saveOrder() {
        return inTransaction(em -> {
            CafeOrder order = new CafeOrder("山田");
            order.addItem(new OrderItem("ラテ", 2));
            order.addItem(new OrderItem("ケーキ", 1));
            em.persist(order);
            return order;
        }).getId();
    }

    /** JPAの対応付けを通さず、表の行をSQLで直接数える。 */
    private long countItems(long orderId) {
        return inTransaction(em -> ((Number) em.createNativeQuery(
                        "SELECT COUNT(*) FROM order_item WHERE order_id = " + orderId)
                .getSingleResult()).longValue());
    }

    private <T> T inTransaction(Function<EntityManager, T> work) {
        EntityManager em = factory.createEntityManager();
        try {
            em.getTransaction().begin();
            T result = work.apply(em);
            em.getTransaction().commit();
            return result;
        } finally {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            em.close();
        }
    }
}
