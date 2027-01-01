package cafe.security;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** 要件を固定する参照専用のテスト。 */
@WebMvcTest(OrderController.class)
@Import({SecurityConfig.class, Users.class, OrderStore.class})
class OrderOwnerTest {
    @Autowired
    MockMvc mvc;

    @Autowired
    OrderStore orders;

    private static RequestPostProcessor as(String name, String role) {
        return user(name).roles(role);
    }

    @Test
    void listShowsOnlyMyOrders() throws Exception {
        mvc.perform(get("/api/orders").with(as("yamada", "USER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(1))
                .andExpect(jsonPath("$[1].id").value(3));
    }

    @Test
    void userParameterCannotChangeTheOwner() throws Exception {
        mvc.perform(get("/api/orders").param("user", "sato").with(as("yamada", "USER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].owner").value("yamada"));
    }

    @Test
    void myOrderIsVisible() throws Exception {
        mvc.perform(get("/api/orders/2").with(as("sato", "USER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.item").value("tea"));
    }

    @Test
    void othersOrderLooksMissing() throws Exception {
        mvc.perform(get("/api/orders/2").with(as("yamada", "USER"))).andExpect(status().isNotFound());
        mvc.perform(get("/api/orders/99").with(as("yamada", "USER"))).andExpect(status().isNotFound());
    }

    @Test
    void userCannotDelete() throws Exception {
        mvc.perform(delete("/api/orders/1").with(as("yamada", "USER")).with(csrf()))
                .andExpect(status().isForbidden());
        assertTrue(orders.findById(1).isPresent(), "403を返したのに、注文が消えています");
    }

    @Test
    @DirtiesContext
    void adminCanDelete() throws Exception {
        mvc.perform(delete("/api/orders/1").with(as("tencho", "ADMIN")).with(csrf()))
                .andExpect(status().isNoContent());
        assertTrue(orders.findById(1).isEmpty());
    }
}
