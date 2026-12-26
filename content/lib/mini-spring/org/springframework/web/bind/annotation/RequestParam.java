package org.springframework.web.bind.annotation;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** URLの ? の後ろの値を受け取る。 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.PARAMETER)
public @interface RequestParam {
    /** 項目の名前。空なら引数の名前。 */
    String value() default "";
    boolean required() default true;
    String defaultValue() default NO_DEFAULT;
    /** 既定値が書かれていない印。 */
    String NO_DEFAULT = "\u0000";
}
