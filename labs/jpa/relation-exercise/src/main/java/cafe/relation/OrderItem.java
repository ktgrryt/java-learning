package cafe.relation;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;

/** 注文の明細。表は order_item で、外部キー order_id を持つ側です。 */
@Entity
@Table(name = "order_item")
public class OrderItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    // TODO 1: @Transient（DBに対応させない印）を消し、order_id の列で注文につなぐ宣言にする。
    //         明細だけを読んだときは、注文をまだ読まないこと
    @Transient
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
