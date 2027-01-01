package cafe.order;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface OrderRepository extends JpaRepository<CafeOrder, Long> {

    List<CafeOrder> findByStatusOrderById(OrderStatus status);

    List<CafeOrder> findByCustomerOrderByOrderedOnDescIdDesc(String customer, Pageable pageable);

    @Query("""
            select new cafe.order.CustomerTotal(o.customer, sum(o.total))
            from CafeOrder o
            where o.status = :status
            group by o.customer
            order by sum(o.total) desc
            """)
    List<CustomerTotal> sumByCustomer(OrderStatus status);
}
