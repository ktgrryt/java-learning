package cafe.security;

import java.security.Principal;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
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
    @GetMapping
    List<CafeOrder> mine(Principal user) {
        return orders.findByOwner(user.getName());
    }

    /** ログインした人の注文1件。自分のものでなければ、無いときと同じ404にする。 */
    @GetMapping("/{id}")
    ResponseEntity<CafeOrder> one(@PathVariable long id, Principal user) {
        return ResponseEntity.of(orders.findByIdAndOwner(id, user.getName()));
    }

    /** 注文を消す。ADMIN だけができる。 */
    @PreAuthorize("hasRole('ADMIN')")
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable long id) {
        orders.delete(id);
    }
}
