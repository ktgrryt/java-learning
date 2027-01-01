package cafe.security;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;

/** 練習用の利用者。実務では、DBや社内の認証サーバーから読む。 */
@Configuration
public class Users {
    @Bean
    PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    @Bean
    UserDetailsService userDetailsService(PasswordEncoder encoder) {
        return new InMemoryUserDetailsManager(
                User.withUsername("yamada").password(encoder.encode("yamada-pass")).roles("USER").build(),
                User.withUsername("sato").password(encoder.encode("sato-pass")).roles("USER").build(),
                User.withUsername("tencho").password(encoder.encode("tencho-pass")).roles("ADMIN").build());
    }
}
