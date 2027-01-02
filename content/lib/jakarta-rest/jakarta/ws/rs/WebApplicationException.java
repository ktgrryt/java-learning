package jakarta.ws.rs;

import jakarta.ws.rs.core.Response;

/** HTTPの状態コードを持つ例外。REST Clientでは、400以上の応答を受け取るとこれになる。 */
public class WebApplicationException extends RuntimeException {
    private final Response response;

    public WebApplicationException(String message, int status) {
        super(message);
        this.response = Response.status(status).build();
    }

    public Response getResponse() {
        return response;
    }
}
