package io.smallrye.config;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** 名前の始まりが同じ設定を、1つのインターフェースにまとめて受け取る。 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.TYPE)
public @interface ConfigMapping {
    /** 設定の名前の始まり。 */
    String prefix();
}
