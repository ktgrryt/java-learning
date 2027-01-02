package org.eclipse.microprofile.rest.client.inject;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** このインターフェースの実装を作ってもらう。URLは 設定の configKey/mp-rest/url で決める。 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.TYPE)
public @interface RegisterRestClient {
    String configKey() default "";
    String baseUri() default "";
}
