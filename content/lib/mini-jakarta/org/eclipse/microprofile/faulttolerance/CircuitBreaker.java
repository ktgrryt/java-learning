package org.eclipse.microprofile.faulttolerance;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** 失敗が続く相手を、しばらく呼ばない。 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface CircuitBreaker {
    /** 失敗の割合を、直近の何回で調べるか。 */
    int requestVolumeThreshold() default 20;
    double failureRatio() default 0.5;
    /** 開いてから、試しに1回呼ぶまでの時間（ミリ秒）。 */
    long delay() default 5000;
    int successThreshold() default 1;
}
