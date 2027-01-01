import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

public class NativeProbe {
    private static final HttpClient CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(2)).build();

    public static void main(String[] args) throws Exception {
        if (args.length != 2) throw new IllegalArgumentException("mode and base URL are required");
        if (args[0].equals("wait")) {
            if (get(args[1] + "/api/greeting?name=Ready").statusCode() != 200) System.exit(1);
            return;
        }
        boolean failed = false;
        HttpResponse<String> api = get(args[1] + "/api/greeting?name=Java");
        failed |= report(api.statusCode() == 200
                        && api.body().trim().equals("{\"message\":\"Native, Java\"}"),
                "挨拶のAPIが、期待したJSONを返しました", "挨拶のAPIの応答が期待と違います");
        HttpResponse<String> health = get(args[1] + "/q/health/ready");
        String body = health.body().replaceAll("\\s+", "");
        failed |= report(health.statusCode() == 200
                        && body.contains("\"status\":\"UP\"")
                        && body.contains("\"name\":\"native-greeting\""),
                "Healthが、要求を受けられる（UP）と答えました", "HealthがUPと答えません");
        if (failed) System.exit(1);
    }

    private static HttpResponse<String> get(String url) throws Exception {
        return CLIENT.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(3)).GET().build(),
                HttpResponse.BodyHandlers.ofString());
    }
    private static boolean report(boolean pass, String ok, String ng) {
        System.out.printf("%s  %s%n", pass ? "OK" : "NG", pass ? ok : ng);
        return !pass;
    }
}
