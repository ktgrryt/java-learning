package jq.web;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * web/ ディレクトリの静的ファイルを配信する。
 *
 * 学習用のローカルアプリなので凝ったことはしないが、ディレクトリ外への
 * パス脱出（`../` など）は必ず弾く。
 */
public final class StaticHandler implements HttpHandler {

    private static final Map<String, String> CONTENT_TYPES = Map.of(
            ".html", "text/html; charset=utf-8",
            ".css", "text/css; charset=utf-8",
            ".js", "text/javascript; charset=utf-8",
            ".json", "application/json; charset=utf-8",
            ".svg", "image/svg+xml",
            ".ico", "image/x-icon",
            ".png", "image/png",
            ".webp", "image/webp",
            ".woff2", "font/woff2");

    private final Path root;

    public StaticHandler(Path root) throws IOException {
        // root自体も実体へ解決し、後続の包含判定をsymlinkを含まない同じ基準で行う。
        this.root = root.toRealPath();
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        try {
            // 画面そのものを別の名前（DNSリバインディング）で開かせない。
            // ここを通すと、その画面のJavaScriptが同一オリジンとして /api を叩けてしまう
            if (!RequestGuard.isAllowedStatic(exchange)) {
                RequestGuard.logRejection(exchange);
                send(exchange, 403, "text/plain; charset=utf-8",
                        RequestGuard.REJECT_MESSAGE.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                return;
            }

            String method = exchange.getRequestMethod();
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                exchange.getResponseHeaders().set("Allow", "GET, HEAD");
                send(exchange, 405, "text/plain; charset=utf-8",
                        ("このURLは " + method + " を受け付けません").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                return;
            }

            String rawPath = exchange.getRequestURI().getPath();
            if (rawPath.equals("/") || rawPath.isEmpty()) {
                rawPath = "/index.html";
            }
            Path target = resolveRegularFileUnder(root, rawPath.substring(1));
            if (target == null) {
                send(exchange, 404, "text/plain; charset=utf-8",
                        ("見つかりません: " + rawPath).getBytes(java.nio.charset.StandardCharsets.UTF_8));
                return;
            }
            Headers headers = exchange.getResponseHeaders();
            if (rawPath.endsWith(".webp") && exchange.getRequestURI().getQuery() != null) {
                // カフェの絵は1枚が数百KBあるうえ、URLに版（?v=）が付くので差し替えても古い絵は出ない
                headers.add("Cache-Control", "private, max-age=2592000, immutable");
            } else if (rawPath.endsWith(".js") || rawPath.endsWith(".css")) {
                // 編集がすぐ反映されるよう、使う前に必ず聞きに来させる（no-cache）。変わっていなければ
                // 304 で済み、ブラウザは前に解釈したスクリプトをそのまま使える（no-store だと毎回やり直す）
                String tag = entityTag(target);
                headers.add("Cache-Control", "private, no-cache");
                headers.add("ETag", tag);
                if (tag.equals(exchange.getRequestHeaders().getFirst("If-None-Match"))) {
                    setSecurityHeaders(headers);
                    exchange.sendResponseHeaders(304, -1);
                    return;
                }
            } else {
                headers.add("Cache-Control", "no-store");
            }
            byte[] body = "HEAD".equals(method) ? new byte[0] : Files.readAllBytes(target);
            send(exchange, 200, contentType(target.getFileName().toString()), body);
        } finally {
            exchange.close();
        }
    }

    /**
     * root の下のファイルとして解決する。パスとして扱えない要求なら null。
     *
     * URLのパスはデコードされて渡ってくるので、{@code /%00} のように
     * ファイル名に使えない文字が混ざることがある（{@code Path#resolve} が
     * InvalidPathException を投げる）。投げっぱなしにすると、JDKのhttpserverは
     * 既定のログレベルでは何も出さずに接続を切るため、応答も痕跡も残らない。
     * 存在しないのと同じ扱いにして 404 で答える。
     */
    static Path resolveRegularFileUnder(Path root, String relative) {
        try {
            Path candidate = root.resolve(relative).normalize();
            if (!candidate.startsWith(root)) {
                return null;
            }
            // normalize/startsWithだけではroot内のsymlinkが外部を指すケースを防げない。
            // 実体パスへ解決した後でもroot配下にある通常ファイルだけを配信する。
            Path real = candidate.toRealPath();
            return real.startsWith(root)
                    && Files.isRegularFile(real, LinkOption.NOFOLLOW_LINKS) ? real : null;
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    /** ファイルの更新時刻と大きさから作る印。編集すれば必ず変わる。 */
    private static String entityTag(Path file) throws IOException {
        return "\"" + Long.toHexString(Files.getLastModifiedTime(file).to(TimeUnit.NANOSECONDS))
                + "-" + Long.toHexString(Files.size(file)) + "\"";
    }

    private static String contentType(String fileName) {
        int dot = fileName.lastIndexOf('.');
        String ext = dot >= 0 ? fileName.substring(dot) : "";
        return CONTENT_TYPES.getOrDefault(ext, "application/octet-stream");
    }

    /**
     * 応答を1本返す。/api も含めた全レスポンスがここを通る。
     *
     * ついでに防御用のヘッダを付ける。中身を読まれることはない（同一生成元ポリシー）が、
     * 外部のページが {@code <iframe src="http://localhost:8123">} でこの画面を埋め込むことは
     * できてしまう。埋め込めると、透明にして重ねた上から「進捗をリセット」を押させる
     * （クリックジャッキング）ことや、このアプリが動いているかを外から調べることができる。
     * {@code X-Frame-Options} と {@code frame-ancestors} でどちらも塞ぐ。
     *
     * CSPは万一この画面にスクリプトを差し込まれたときの保険。画面は自分のJSファイルしか
     * 読まないので {@code 'self'} で足りる（インラインの style 属性を1箇所だけ使っているため
     * style-src には unsafe-inline が要る。favicon はSVGのdata:URLなので img-src に data: が要る）。
     *
     * <p>gzipはかけない。相手は必ず同じマシンのブラウザなので、{@code /api/state}（4MB超）でも
     * 受け渡しは数十ミリ秒で済む。圧縮すると受け渡しは速くならず、圧縮にかかる0.1秒あまりだけ
     * 画面が遅く出ていた（2027-01に実測）。</p>
     */
    static void send(HttpExchange exchange, int status, String contentType, byte[] body) throws IOException {
        Headers headers = exchange.getResponseHeaders();
        headers.set("Content-Type", contentType);
        setSecurityHeaders(headers);

        if ("HEAD".equals(exchange.getRequestMethod())) {
            exchange.sendResponseHeaders(status, -1);
            return;
        }

        exchange.sendResponseHeaders(status, body.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(body);
        }
    }

    /** 200 と 304 の両方で同じ防御用ヘッダを付ける。 */
    private static void setSecurityHeaders(Headers headers) {
        headers.set("X-Frame-Options", "DENY");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Referrer-Policy", "no-referrer");
        headers.set("Cross-Origin-Resource-Policy", "same-origin");
        headers.set("Cross-Origin-Opener-Policy", "same-origin");
        headers.set("Content-Security-Policy",
                "default-src 'self'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
                + "frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    }
}
