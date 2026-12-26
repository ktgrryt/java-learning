package jq.web;

import java.io.InputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** 更新の確認が、本文の途中で黙った相手をいつまでも待たないことを検査する。 */
public final class UpdateCheckTimeoutCheck {

    private UpdateCheckTimeoutCheck() {
    }

    public static void main(String[] args) throws Exception {
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            Thread peer = new Thread(() -> {
                try (Socket socket = server.accept()) {
                    socket.getInputStream().read(new byte[4096]);
                    socket.getOutputStream().write(
                            "HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\nversion"
                                    .getBytes(StandardCharsets.US_ASCII));
                    socket.getOutputStream().flush();
                    Thread.sleep(30_000);   // 残りを送らずに黙る
                } catch (Exception ignored) {
                    // 相手が切ったら終わり
                }
            });
            peer.setDaemon(true);
            peer.start();

            long startedAt = System.nanoTime();
            boolean timedOut = false;
            // UpdateCheck.refresh と同じく、client を閉じるところまで含めて測る
            try (HttpClient client = HttpClient.newHttpClient()) {
                HttpResponse<InputStream> response = client.send(
                        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.getLocalPort() + "/"))
                                .timeout(Duration.ofSeconds(5)).build(),
                        HttpResponse.BodyHandlers.ofInputStream());
                UpdateCheck.readCapped(response.body(), Duration.ofMillis(500));
            } catch (TimeoutException e) {
                timedOut = true;
            }
            long tookMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt);
            if (!timedOut || tookMs > 5_000) {
                throw new AssertionError("本文の途中で止まった相手を待ち続けています: timedOut="
                        + timedOut + " " + tookMs + "ms");
            }
        }
        System.out.println("update check（本文の途中で止まった相手を時間で打ち切る）: 合格");
    }
}
