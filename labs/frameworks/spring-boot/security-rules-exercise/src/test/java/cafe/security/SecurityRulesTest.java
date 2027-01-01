package cafe.security;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** 要件を固定する参照専用のテスト。 */
@WebMvcTest(CafeController.class)
@Import({SecurityConfig.class, Users.class})
class SecurityRulesTest {
    @Autowired
    MockMvc mvc;

    private static RequestPostProcessor yamada() {
        return httpBasic("yamada", "yamada-pass");
    }

    private static RequestPostProcessor tencho() {
        return httpBasic("tencho", "tencho-pass");
    }

    @Test
    void menuIsPublic() throws Exception {
        mvc.perform(get("/api/menu")).andExpect(status().isOk());
    }

    @Test
    void ordersNeedLogin() throws Exception {
        mvc.perform(get("/api/orders")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/orders").with(httpBasic("yamada", "wrong"))).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/orders").with(yamada())).andExpect(status().isOk());
    }

    @Test
    void adminPagesNeedAdminRole() throws Exception {
        mvc.perform(get("/api/admin/sales")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/sales").with(yamada())).andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/sales").with(tencho())).andExpect(status().isOk());
    }

    @Test
    void onlyAdminCanAddMenu() throws Exception {
        mvc.perform(post("/api/menu").with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/menu").with(csrf()).with(yamada())).andExpect(status().isForbidden());
        mvc.perform(post("/api/menu").with(csrf()).with(tencho())).andExpect(status().isCreated());
    }

    @Test
    void unlistedUrlNeedsLogin() throws Exception {
        mvc.perform(get("/api/new-feature")).andExpect(status().isUnauthorized());
    }

    @Test
    void postNeedsCsrfToken() throws Exception {
        mvc.perform(post("/api/orders").with(yamada())).andExpect(status().isForbidden());
        mvc.perform(post("/api/orders").with(yamada()).with(csrf())).andExpect(status().isCreated());
    }
}
