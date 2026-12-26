package org.springframework.http;

/** ステータスと本文の組。教材で使う作り方だけ。 */
public final class ResponseEntity<T> {
    private final int status;
    private final T body;

    private ResponseEntity(int status, T body) {
        this.status = status;
        this.body = body;
    }

    public int statusCode() {
        return status;
    }

    public T getBody() {
        return body;
    }

    public static <T> ResponseEntity<T> ok(T body) {
        return new ResponseEntity<>(200, body);
    }

    public static BodyBuilder status(HttpStatus status) {
        return new BodyBuilder(status.value());
    }

    public static BodyBuilder notFound() {
        return status(HttpStatus.NOT_FOUND);
    }

    public static BodyBuilder noContent() {
        return status(HttpStatus.NO_CONTENT);
    }

    public static final class BodyBuilder {
        private final int status;

        private BodyBuilder(int status) {
            this.status = status;
        }

        public <T> ResponseEntity<T> body(T body) {
            return new ResponseEntity<>(status, body);
        }

        public <T> ResponseEntity<T> build() {
            return new ResponseEntity<>(status, null);
        }
    }
}
