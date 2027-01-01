package cafe.relation;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;

import java.util.ArrayList;
import java.util.List;

/** 注文。明細を一覧で持ちますが、cafe_order の表に明細の列はありません。 */
@Entity
@Table(name = "cafe_order")
public class CafeOrder {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String customer;

    // TODO 2: @Transient を消し、明細の order が持つ関連の「反対側」だと宣言する。
    //         注文の保存と削除は明細にも伝え、一覧から外した明細の行は消すこと
    @Transient
    private List<OrderItem> items = new ArrayList<>();

    protected CafeOrder() {
    }

    public CafeOrder(String customer) {
        this.customer = customer;
    }

    public void addItem(OrderItem item) {
        // TODO 3: 一覧に足し、明細の側にも、この注文を覚えさせる
    }

    public void removeItem(OrderItem item) {
        // TODO 4: 一覧から外し、明細の側も、注文を忘れさせる
    }

    public Long getId() {
        return id;
    }

    public String getCustomer() {
        return customer;
    }

    /** 勝手に足されないように、読むだけの一覧を返します。 */
    public List<OrderItem> getItems() {
        return List.copyOf(items);
    }
}
