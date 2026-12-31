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
        allow("同一オリジン localhost", headers("Host", "localhost:8123",
                "Origin", "http://localhost:8123", "Sec-Fetch-Site", "same-origin"));
        allow("同一オリジン 127.0.0.1", headers("Host", "127.0.0.1:8123",
                "Origin", "http://127.0.0.1:8123", "Sec-Fetch-Site", "same-origin"));
        allow("同一オリジン IPv6 [::1]", headers("Host", "[::1]:8123",
                "Origin", "http://[::1]:8123", "Sec-Fetch-Site", "same-origin"));
        allow("同一オリジン 127.1 短縮表記", headers("Host", "127.1:8123",
                "Origin", "http://127.1:8123", "Sec-Fetch-Site", "same-origin"));
        allow("ブラウザ外CLI（curl等）", headers("Host", "localhost:8123"));
        allow("別サイトからの通常リンク遷移（GET document navigate）", headers(
                "Host", "localhost:8123",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "document"));

        // ---- 拒否すべき危険なリクエスト ----
        deny("Hostヘッダ欠落", headers());
        deny("DNSリバインディング（外部ドメイン）", headers("Host", "evil.example:8123",
                "Origin", "http://evil.example:8123", "Sec-Fetch-Site", "same-origin"));
        deny("localhost前置の偽ドメイン", headers("Host", "localhost.evil.example:8123",
                "Origin", "http://localhost.evil.example:8123"));
        deny("外部サイトからのfetch/POST", headers("Host", "localhost:8123",
                "Origin", "https://evil.example", "Sec-Fetch-Site", "cross-site"));
        deny("外部サイトからのform POST遷移", headers(
                "Host", "localhost:8123",
                "Origin", "https://evil.example",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "document"));
        deny("同一localhostの別ポートからの操作", headers("Host", "localhost:8123",
                "Origin", "http://localhost:3000", "Sec-Fetch-Site", "same-site"));
        deny("sandbox iframe の Origin: null", headers("Host", "localhost:8123",
                "Origin", "null", "Sec-Fetch-Site", "cross-site"));
        deny("外部サイトからのiframe埋め込み", headers(
                "Host", "localhost:8123",
                "Sec-Fetch-Site", "cross-site",
                "Sec-Fetch-Mode", "navigate",
                "Sec-Fetch-Dest", "iframe"));
        deny("file:// オリジン", headers("Host", "localhost:8123",
                "Origin", "file://", "Sec-Fetch-Site", "cross-site"));
        deny("127以外のIPv4", headers("Host", "192.168.1.10:8123"));

        System.out.println("request guard security: すべて合格");
    }

    private static void allow(String label, Headers headers) {
        if (!RequestGuard.isAllowed(new StubExchange(headers))) {
            throw new AssertionError("許可すべきリクエストが拒否されました: " + label);
        }
    }

    private static void deny(String label, Headers headers) {
        if (RequestGuard.isAllowed(new StubExchange(headers))) {
            throw new AssertionError("拒否すべきリクエストが通ってしまいました: " + label);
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
        private final Headers requestHeaders;

        StubExchange(Headers requestHeaders) {
            this.requestHeaders = requestHeaders;
        }

        @Override public Headers getRequestHeaders() { return requestHeaders; }
        @Override public Headers getResponseHeaders() { return new Headers(); }
        @Override public URI getRequestURI() { return URI.create("/api/run"); }
        @Override public String getRequestMethod() { return "POST"; }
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
