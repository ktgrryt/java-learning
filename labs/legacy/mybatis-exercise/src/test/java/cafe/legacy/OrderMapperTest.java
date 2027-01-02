package cafe.legacy;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.InputStream;
import java.sql.Statement;
import java.util.List;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 本物のMyBatisで検索する。このファイルは直さない。 */
class OrderMapperTest {
    private static SqlSessionFactory factory;

    @BeforeAll
    static void createOrders() throws Exception {
        try (InputStream config = Resources.getResourceAsStream("mybatis-config.xml")) {
            factory = new SqlSessionFactoryBuilder().build(config);
        }
        try (SqlSession session = factory.openSession();
             Statement statement = session.getConnection().createStatement()) {
            statement.execute("""
                    CREATE TABLE orders (
                      id BIGINT PRIMARY KEY,
                      customer VARCHAR(40) NOT NULL,
                      status VARCHAR(10) NOT NULL,
                      total INT NOT NULL
                    )""");
            statement.execute("""
                    INSERT INTO orders VALUES
                      (1, '山田',      'NEW',    1200),
                      (2, '小山',      'PAID',   3000),
                      (3, 'O''Brien',  'PAID',    800),
                      (4, '山口',      'CANCEL', 3000),
                      (5, '佐藤',      'NEW',    5000)""");
        }
    }

    private static List<Long> ids(String customer, Integer minTotal, List<String> statuses, String sort) {
        try (SqlSession session = factory.openSession()) {
            return session.getMapper(OrderMapper.class)
                    .search(new OrderSearch(customer, minTotal, statuses, sort))
                    .stream().map(Order::id).toList();
        }
    }

    @Test
    @DisplayName("条件をすべて入れる")
    void allConditions() {
        assertEquals(List.of(2L), ids("山", 2000, List.of("NEW", "PAID"), "id"));
    }

    @Test
    @DisplayName("① 名前に ' が入っていても探せる")
    void quoteInName() {
        assertEquals(List.of(3L), ids("O'Brien", 0, List.of("PAID"), "id"));
    }

    @Test
    @DisplayName("① SQLのかけらを入れられても、ただの文字として探す")
    void injection() {
        assertEquals(List.of(), ids("' OR 1=1 --", 0, List.of("NEW"), "id"));
    }

    @Test
    @DisplayName("② 何も入れなければ全件を返す")
    void noCondition() {
        assertEquals(List.of(1L, 2L, 3L, 4L, 5L), ids(null, null, List.of(), null));
    }

    @Test
    @DisplayName("② 空文字は、入力が無いのと同じに扱う")
    void emptyName() {
        assertEquals(List.of(2L, 4L, 5L), ids("", 3000, List.of(), "id"));
    }

    @Test
    @DisplayName("② 状態だけで絞る")
    void statusOnly() {
        assertEquals(List.of(1L, 5L), ids(null, null, List.of("NEW"), "id"));
    }

    @Test
    @DisplayName("③ 金額の高い順。同じ金額なら番号順")
    void sortByTotal() {
        assertEquals(List.of(5L, 2L, 4L, 1L, 3L), ids(null, null, List.of(), "total"));
    }

    @Test
    @DisplayName("③ 知らない並べ方は、番号順にする")
    void unknownSort() {
        assertEquals(List.of(1L, 5L), ids(null, null, List.of("NEW"), "id DESC"));
    }
}
