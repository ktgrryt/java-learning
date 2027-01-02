package jakarta.ws.rs;

/** 相手につながらないなど、HTTPの応答を受け取れなかったときの例外。 */
public class ProcessingException extends RuntimeException {
    public ProcessingException(String message) {
        super(message);
    }
}
