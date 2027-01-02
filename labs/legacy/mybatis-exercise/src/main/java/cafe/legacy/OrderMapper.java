package cafe.legacy;

import java.util.List;

/** 中身のSQLは OrderMapper.xml にある。メソッド名と、XMLの id が対応する。 */
public interface OrderMapper {
    List<Order> search(OrderSearch search);
}
