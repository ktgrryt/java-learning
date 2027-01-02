package org.eclipse.microprofile.faulttolerance;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** 失敗したら、もう一度呼ぶ。maxRetries は、1回目のあとに試す回数。 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface Retry {
    int maxRetries() default 3;
    /** 次に試すまで待つ時間（ミリ秒）。 */
    long delay() default 0;
    Class<? extends Throwable>[] retryOn() default {Exception.class};
    Class<? extends Throwable>[] abortOn() default {};
}
