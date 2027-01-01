package cafe.relation;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

/** 注文の明細。表は order_item で、外部キー order_id を持つ側です。 */
@Entity
@Table(name = "order_item")
public class OrderItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "order_id", nullable = false)
    private CafeOrder order;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private int quantity;

    protected OrderItem() {
    }

    public OrderItem(String name, int quantity) {
        this.name = name;
        this.quantity = quantity;
    }

    /** CafeOrder の addItem と removeItem だけが使います。 */
    void setOrder(CafeOrder order) {
        this.order = order;
    }

    public Long getId() {
        return id;
    }

    public CafeOrder getOrder() {
        return order;
    }

    public String getName() {
        return name;
    }

    public int getQuantity() {
        return quantity;
    }
}
