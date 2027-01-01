package cafe.security;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/orders")
public class OrderController {
    private final OrderStore orders;

    public OrderController(OrderStore orders) {
        this.orders = orders;
    }

    /** ログインした人の注文の一覧。 */
    // TODO 1: ?user=sato と書けば、他人の一覧が見える
    @GetMapping
    List<CafeOrder> mine(@RequestParam String user) {
        return orders.findByOwner(user);
    }

    /** ログインした人の注文1件。自分のものでなければ、無いときと同じ404にする。 */
    // TODO 2: 番号を変えれば、他人の注文が見える
    @GetMapping("/{id}")
    ResponseEntity<CafeOrder> one(@PathVariable long id) {
        return ResponseEntity.of(orders.findById(id));
    }

    /** 注文を消す。ADMIN だけができる。 */
    // TODO 3: ログインしていれば、誰でも消せる
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable long id) {
        orders.delete(id);
    }
}
