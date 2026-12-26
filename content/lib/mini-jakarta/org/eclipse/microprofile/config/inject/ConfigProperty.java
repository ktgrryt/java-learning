package org.eclipse.microprofile.config.inject;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** 設定の値を受け取る。 */
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.PARAMETER, ElementType.FIELD})
public @interface ConfigProperty {
    /** 設定の名前。 */
    String name();
    String defaultValue() default UNCONFIGURED;
    /** 既定値が書かれていない印。 */
    String UNCONFIGURED = "\u0000";
}
