package org.springframework.boot.context.properties;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** 名前の始まりが同じ設定を、1つの型にまとめて受け取る。 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.TYPE)
public @interface ConfigurationProperties {
    /** 設定の名前の始まり。 */
    String value() default "";
    String prefix() default "";
}
