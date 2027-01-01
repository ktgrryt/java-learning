package cafe.security;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CafeController {
    @GetMapping("/api/menu")
    List<String> menu() {
        return List.of("coffee", "tea");
    }

    @PostMapping("/api/menu")
    @ResponseStatus(HttpStatus.CREATED)
    String addMenu() {
        return "added";
    }

    @GetMapping("/api/orders")
    List<String> orders() {
        return List.of("order-1");
    }

    @PostMapping("/api/orders")
    @ResponseStatus(HttpStatus.CREATED)
    String order() {
        return "created";
    }

    @GetMapping("/api/admin/sales")
    String sales() {
        return "12000";
    }
}
