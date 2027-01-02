package org.eclipse.microprofile.faulttolerance.exceptions;

/** 決めた時間までに終わらなかったときの例外。 */
public class TimeoutException extends RuntimeException {
    public TimeoutException(String message) {
        super(message);
    }
}
