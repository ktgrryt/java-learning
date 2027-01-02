package org.eclipse.microprofile.faulttolerance.exceptions;

/** 回路が開いていて、相手を呼ばなかったときの例外。 */
public class CircuitBreakerOpenException extends RuntimeException {
    public CircuitBreakerOpenException(String message) {
        super(message);
    }
}
