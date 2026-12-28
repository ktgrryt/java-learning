import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

public class ApiClient {
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(1))
            .build();

    public static void main(String[] args) throws InterruptedException {
        String baseUrl = args[0];
        ApiClient demo = new ApiClient();
        demo.get(baseUrl + "/api/items/1");
        demo.get(baseUrl + "/api/items/99");
        demo.get(baseUrl + "/api/slow");
    }

    private void get(String url) throws InterruptedException {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                // TODO: サーバーの2秒の遅延より短い、500msの応答タイムアウトを設定する
                .header("Accept", "application/json")
                .GET().build();
        try {
            HttpResponse<String> response = client.send(request,
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            System.out.println(response.statusCode() + " " + response.body());
        // TODO: HttpTimeoutException を捕まえて "TIMEOUT " + request.uri().getPath() を出力する
        } catch (IOException e) {
            System.out.println("I/O ERROR " + e.getClass().getSimpleName());
        }
    }
}
