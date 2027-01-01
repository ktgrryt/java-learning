package cafe.security;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class SecurityConfig {
    @Bean
    SecurityFilterChain security(HttpSecurity http) {
        http
            // TODO 1: 誰でも、何でもできてしまう
            .authorizeHttpRequests(auth -> auth
                .anyRequest().permitAll())
            // TODO 2: POSTが403になったので、CSRFの確認を止めてしまった
            .csrf(csrf -> csrf.disable())
            .httpBasic(Customizer.withDefaults());
        return http.build();
    }
}
