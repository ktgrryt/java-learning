package cafe.order;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;

@Entity
@Table(name = "cafe_order")
public class CafeOrder {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String customer;

    @Enumerated(EnumType.STRING)
    private OrderStatus status;

    private int total;

    private LocalDate orderedOn;

    protected CafeOrder() {
    }

    public CafeOrder(String customer, OrderStatus status, int total, LocalDate orderedOn) {
        this.customer = customer;
        this.status = status;
        this.total = total;
        this.orderedOn = orderedOn;
    }

    public Long getId() {
        return id;
    }

    public String getCustomer() {
        return customer;
    }

    public OrderStatus getStatus() {
        return status;
    }

    public int getTotal() {
        return total;
    }

    public LocalDate getOrderedOn() {
        return orderedOn;
    }
}
