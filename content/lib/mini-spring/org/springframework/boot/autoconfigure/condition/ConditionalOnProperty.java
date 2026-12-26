package org.springframework.boot.autoconfigure.condition;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** 設定の値を見て、登録するかどうかを決める。 */
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.METHOD, ElementType.TYPE})
public @interface ConditionalOnProperty {
    /** 設定の名前。 */
    String[] value() default {};
    String[] name() default {};
    /** この値のときだけ当てはまる。空なら、false 以外の値があれば当てはまる。 */
    String havingValue() default "";
}
