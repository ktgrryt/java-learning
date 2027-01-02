package jq.web;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpContext;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpPrincipal;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;

/**
 * RequestGuard（DNSリバインディング・クロスサイトPOST・別ポートlocalhost・iframe埋め込み防御）を回帰検査する。
 */
public final class RequestGuardCheck {

    private RequestGuardCheck() {
    }

    public static void main(String[] args) {
        // ---- 許可すべき正当なリクエスト ----
        allowApi("同一オリジン localhost", "POST", "/api/run", headers("Host", "localhost:8123",
                "Origin", "http://localhost:8123", "Sec-Fetch-Site", "same-origin"));
        allowApi("同一オリジン 127.0.0.1", "POST", "/api/run", headers("Host", "127.0.0.1:8123",
                "Origin", "http://127.0.0.1:8123", "Sec-Fetch-Site", "same-origin"));
        allowApi("同一オリジン IPv6 [::1]", "POST", "/api/run", headers("Host", "[::1]:8123",
                "Origin", "http://[::1]:8123", "Sec-Fetch-Site", "same-origin"));
        allowApi("同一オリジン 127.1 短縮表記", "POST", "/api/run", headers("Host", "127.1:8123",
                "Origin", "http://127.1:8123", "Sec-Fetch-Site", "same-origin"));
        allowApi("ブラウザ外CLI（curl等）", "POST", "/api/run", headers("Host", "localhost:8123"));
        allowStatic("別サイトからの通常リンク遷移（静的GET document navigate）", "GET", "/", headers(
                "Host", "localhost:8123",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "document"));

        // ---- 拒否すべき危険なリクエスト ----
        denyApi("Hostヘッダ欠落", "POST", "/api/run", headers());
        denyApi("重複Hostヘッダ", "POST", "/api/run", headers(
                "Host", "localhost:8123", "Host", "evil.example:8123"));
        denyApi("重複Originヘッダ", "POST", "/api/run", headers("Host", "localhost:8123",
                "Origin", "http://localhost:8123", "Origin", "https://evil.example"));
        denyApi("重複Sec-Fetch-Siteヘッダ", "POST", "/api/run", headers("Host", "localhost:8123",
                "Sec-Fetch-Site", "same-origin", "Sec-Fetch-Site", "cross-site"));
        denyApi("DNSリバインディング（外部ドメイン）", "POST", "/api/run", headers("Host", "evil.example:8123",
                "Origin", "http://evil.example:8123", "Sec-Fetch-Site", "same-origin"));
        denyApi("localhost前置の偽ドメイン", "POST", "/api/run", headers("Host", "localhost.evil.example:8123",
                "Origin", "http://localhost.evil.example:8123"));
        denyApi("外部サイトからのfetch/POST", "POST", "/api/run", headers("Host", "localhost:8123",
                "Origin", "https://evil.example", "Sec-Fetch-Site", "cross-site"));
        denyApi("外部サイトからのform POST遷移（Originあり）", "POST", "/api/run", headers(
                "Host", "localhost:8123",
                "Origin", "https://evil.example",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "document"));
        denyApi("外部サイトからのform POST遷移（Origin欠落でも拒否）", "POST", "/api/run", headers(
                "Host", "localhost:8123",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "document"));
        denyApi("外部サイトからのAPI GET直接遷移（/api/update等）", "GET", "/api/update", headers(
                "Host", "localhost:8123",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "document"));
        denyStatic("外部サイトからの静的POST遷移", "POST", "/", headers(
                "Host", "localhost:8123",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "document"));
        denyApi("同一localhostの別ポートからの操作", "POST", "/api/run", headers("Host", "localhost:8123",
                "Origin", "http://localhost:3000", "Sec-Fetch-Site", "same-site"));
        denyApi("httpsスキームOriginの不一致", "POST", "/api/run", headers("Host", "localhost:8123",
                "Origin", "https://localhost:8123", "Sec-Fetch-Site", "same-origin"));
        denyApi("範囲外ポート番号（0）", "POST", "/api/run", headers("Host", "localhost:0"));
        denyApi("範囲外ポート番号（70000）", "POST", "/api/run", headers("Host", "localhost:70000"));
        denyApi("sandbox iframe の Origin: null", "POST", "/api/run", headers("Host", "localhost:8123",
                "Origin", "null", "Sec-Fetch-Site", "cross-site"));
        denyStatic("外部サイトからのiframe埋め込み", "GET", "/", headers(
                "Host", "localhost:8123",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "iframe"));
        denyApi("file:// オリジン", "POST", "/api/run", headers("Host", "localhost:8123",
                "Origin", "file://", "Sec-Fetch-Site", "cross-site"));
        denyApi("127以外のIPv4", "POST", "/api/run", headers("Host", "192.168.1.10:8123"));

        // ---- ログ無害化と Content-Type 検証 ----
        String sanitized = RequestGuard.sanitizeForLog("bad\r\n\u001b[31mpath");
        if (sanitized.contains("\r") || sanitized.contains("\n") || sanitized.contains("\u001b")) {
            throw new AssertionError("制御文字がログ無害化で残っています: " + sanitized);
        }
        if (!ApiHandler.isJsonContentType(new StubExchange("POST", "/api/run",
                headers("Content-Type", "application/json; charset=utf-8")))) {
            throw new AssertionError("application/json; charset=utf-8 を許可できませんでした");
        }
        if (ApiHandler.isJsonContentType(new StubExchange("POST", "/api/run",
                headers("Content-Type", "text/plain")))) {
            throw new AssertionError("text/plain を拒否できませんでした");
        }
        if (ApiHandler.isJsonContentType(new StubExchange("POST", "/api/run", headers()))) {
            throw new AssertionError("Content-Type 欠落を拒否できませんでした");
        }

        System.out.println("request guard security: すべて合格");
    }

    private static void allowApi(String label, String method, String path, Headers headers) {
        if (!RequestGuard.isAllowedApi(new StubExchange(method, path, headers))) {
            throw new AssertionError("APIで許可すべきリクエストが拒否されました: " + label);
        }
    }

    private static void denyApi(String label, String method, String path, Headers headers) {
        if (RequestGuard.isAllowedApi(new StubExchange(method, path, headers))) {
            throw new AssertionError("APIで拒否すべきリクエストが通ってしまいました: " + label);
        }
    }

    private static void allowStatic(String label, String method, String path, Headers headers) {
        if (!RequestGuard.isAllowedStatic(new StubExchange(method, path, headers))) {
            throw new AssertionError("静的配信で許可すべきリクエストが拒否されました: " + label);
        }
    }

    private static void denyStatic(String label, String method, String path, Headers headers) {
        if (RequestGuard.isAllowedStatic(new StubExchange(method, path, headers))) {
            throw new AssertionError("静的配信で拒否すべきリクエストが通ってしまいました: " + label);
        }
    }

    private static Headers headers(String... kv) {
        Headers h = new Headers();
        for (int i = 0; i < kv.length; i += 2) {
            h.add(kv[i], kv[i + 1]);
        }
        return h;
    }

    private static final class StubExchange extends HttpExchange {
        private final String method;
        private final URI uri;
        private final Headers requestHeaders;

        StubExchange(String method, String path, Headers requestHeaders) {
            this.method = method;
            this.uri = URI.create(path);
            this.requestHeaders = requestHeaders;
        }

        @Override public Headers getRequestHeaders() { return requestHeaders; }
        @Override public Headers getResponseHeaders() { return new Headers(); }
        @Override public URI getRequestURI() { return uri; }
        @Override public String getRequestMethod() { return method; }
        @Override public HttpContext getHttpContext() { return null; }
        @Override public void close() {}
        @Override public InputStream getRequestBody() { return InputStream.nullInputStream(); }
        @Override public OutputStream getResponseBody() { return OutputStream.nullOutputStream(); }
        @Override public void sendResponseHeaders(int rCode, long responseLength) {}
        @Override public InetSocketAddress getRemoteAddress() { return null; }
        @Override public int getResponseCode() { return 0; }
        @Override public InetSocketAddress getLocalAddress() { return null; }
        @Override public String getProtocol() { return "HTTP/1.1"; }
        @Override public Object getAttribute(String name) { return null; }
        @Override public void setAttribute(String name, Object value) {}
        @Override public void setStreams(InputStream i, OutputStream o) {}
        @Override public HttpPrincipal getPrincipal() { return null; }
    }
}
