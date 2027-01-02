package jq.web;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;

import java.net.URI;
import java.util.Locale;

/**
 * このマシンのブラウザから来たリクエストだけを通す門番。
 *
 * このサーバは受け取ったコードをこのマシンで実行する。つまり届いたリクエストは
 * 中身を問わず任意コード実行になるので、127.0.0.1 だけで待ち受けるだけでは足りない。
 * 次の2つが残る。
 *
 * <ol>
 *   <li><b>他サイトからの横断リクエスト</b> …
 *       学習者が別のタブで開いた悪意あるページのJavaScriptは
 *       {@code http://localhost:8123/api/run} へPOSTを投げられる。リクエストは
 *       学習者のマシンから出ていくので、待ち受けアドレスの制限では防げない。
 *       {@code Content-Type: text/plain} で送れば事前確認（プリフライト）も起きない。
 *       応答は読めないが、コードはもう実行されている。</li>
 *   <li><b>DNSリバインディング</b> …
 *       攻撃者が自分のドメインを 127.0.0.1 に向けると、攻撃ページとこのサーバが
 *       同一オリジンになり、応答（進捗・書きかけのコード）まで読めてしまう。</li>
 * </ol>
 *
 * どちらも {@code Host} と {@code Origin} で見分けられる。この2つはブラウザが必ず
 * 自分で付けるヘッダで、ページ側のJavaScriptからは書き換えられないため、
 * 「このアプリの画面から来たか」の判断材料になる。
 * 加えて {@code Sec-Fetch-Site} も見て、Origin が付かない要求でも別サイト由来なら
 * 断れるようにしている（{@link #isAllowedFetchSite}）。
 */
final class RequestGuard {

    static final String REJECT_MESSAGE =
            "このアプリは、同じパソコンのブラウザで http://localhost:<ポート>/ を開いた"
            + "画面からのみ操作できます（他のサイトからの操作は受け付けません）。";

    private RequestGuard() {
    }

    /** このリクエストを処理してよいか（API用：別サイトからの遷移も拒否）。 */
    static boolean isAllowedApi(HttpExchange exchange) {
        return isAllowed(exchange, false);
    }

    /** このリクエストを処理してよいか（静的配信用：別サイトからの通常GET/HEAD画面遷移のみ許可）。 */
    static boolean isAllowedStatic(HttpExchange exchange) {
        return isAllowed(exchange, true);
    }

    /** このリクエストを処理してよいか（既定は安全側＝クロスサイト遷移を許可しない）。 */
    static boolean isAllowed(HttpExchange exchange) {
        return isAllowed(exchange, false);
    }

    private static boolean isAllowed(HttpExchange exchange, boolean allowCrossSiteNavigate) {
        Headers headers = exchange.getRequestHeaders();

        // Host は「ブラウザがどの名前で繋いだか」。複数付与された場合や localhost 以外の
        // 名前で届いた場合は DNS リバインディング／ヘッダ混入として断る
        String hostHeader = singleHeader(headers, "Host");
        Authority host = parseHostHeader(hostHeader);
        if (host == null || !isLoopbackName(host.name())) {
            return false;
        }

        // Origin と同じくブラウザが自分で付けるヘッダ。Origin が付かない要求でも
        // 「別サイト由来か」だけは分かるので、下の Origin 判定の二重化として先に見る。
        if (!isAllowedFetchSite(exchange, allowCrossSiteNavigate)) {
            return false;
        }

        java.util.List<String> origins = headers.get("Origin");
        if (origins == null || origins.isEmpty()) {
            // Origin が無いのは curl や tools/verify-solutions.sh のようなブラウザ以外の
            // クライアント。ブラウザはGET以外に必ず Origin を付けるので、ここを通しても
            // サイト横断リクエストは通らない（そもそも待ち受けは 127.0.0.1 だけなので、
            // ブラウザを経由せずここへ届く相手は、すでにこのマシンでコードを動かせている）
            return true;
        }
        if (origins.size() != 1) {
            return false;
        }

        // Origin は Host と<b>完全に一致</b>していなければならない。
        //
        // 「localhost なら通す」ではポートの違う別ページを通してしまう。同じマシンで
        // 動いている別のアプリの画面（他プロジェクトの開発サーバ、ローカルで開いた
        // 何かのツールなど）が http://localhost:3000 から叩いてきた場合まで許すことになり、
        // 実測でも fetch とフォーム送信の両方が通ってしまった。
        //
        // このアプリの画面は自分自身へ相対URL（/api/...）で送るので、Origin と Host は
        // 必ず一致する。SSHトンネル越しでも、別ポートで起動していても一致するため、
        // 厳しくしても正当な使い方は壊れない。
        Authority from = parseOrigin(origins.get(0));
        return from != null && from.equals(host);
    }

    /** ホスト名とポートの組。ポートが省略されていたら 80 として扱う。 */
    private record Authority(String name, int port) {
    }

    /**
     * {@code Sec-Fetch-Site} から見て、通してよい相手か。
     *
     * <p>下の Origin 判定は「ブラウザはGET以外に必ず Origin を付ける」という前提に
     * 寄りかかっている。前提が崩れた相手（Origin を付けない古い実装や将来の変更）には
     * フェイルオープンするので、別サイト由来だと分かる手がかりをもう1つ見ておく。</p>
     *
     * <p>値の意味は次の通り。{@code same-origin} はこの画面の中から出た要求、
     * {@code none} はアドレス欄への入力・ブックマーク・{@code open} コマンドのような
     * 利用者自身が始めた移動。どちらも正当なので通す。</p>
     *
     * <p>{@code cross-site} / {@code same-site}（同じ localhost の別ポートはこれ）は
     * 別サイト由来なので原則断るが、<b>静的画面を GET/HEAD で開くための移動だけは通す</b>
     * （{@code allowCrossSiteNavigate == true}）。
     * {@code /api/*} や {@code POST} では、ナビゲーションであっても一切通さない。
     * 一方 iframe への埋め込みは {@code Sec-Fetch-Dest: iframe} で来るのでここで断る。</p>
     */
    private static boolean isAllowedFetchSite(HttpExchange exchange, boolean allowCrossSiteNavigate) {
        Headers headers = exchange.getRequestHeaders();
        java.util.List<String> sites = headers.get("Sec-Fetch-Site");
        if (sites == null || sites.isEmpty()) {
            return true;   // curl などブラウザ以外。ブラウザは必ず付ける
        }
        if (sites.size() != 1) {
            return false;
        }
        String value = sites.get(0).trim().toLowerCase(Locale.ROOT);
        if (value.equals("same-origin") || value.equals("none")) {
            return true;
        }
        if (!allowCrossSiteNavigate) {
            return false;
        }
        String method = exchange.getRequestMethod();
        if (!"GET".equals(method) && !"HEAD".equals(method)) {
            return false;
        }
        String mode = singleHeader(headers, "Sec-Fetch-Mode");
        String dest = singleHeader(headers, "Sec-Fetch-Dest");
        return "navigate".equalsIgnoreCase(mode) && "document".equalsIgnoreCase(dest);
    }

    /** 同名ヘッダがちょうど1つだけあるとき、その値を返す。欠落・重複は null。 */
    private static String singleHeader(Headers headers, String name) {
        java.util.List<String> values = headers.get(name);
        if (values == null || values.size() != 1) {
            return null;
        }
        return values.get(0);
    }

    /** 弾いた理由をコンソールに出す。SSHトンネル経由などで戸惑ったときの手がかり。 */
    static void logRejection(HttpExchange exchange) {
        Headers headers = exchange.getRequestHeaders();
        System.err.println("拒否: " + sanitizeForLog(exchange.getRequestMethod())
                + " " + sanitizeForLog(exchange.getRequestURI().getPath())
                + "（Host: " + sanitizeForLog(headers.getFirst("Host"))
                + " / Origin: " + sanitizeForLog(headers.getFirst("Origin")) + "）"
                + " ― このマシンのブラウザ以外からは操作できません。");
    }

    /** ログ偽造や端末エスケープ混入を防ぐため、制御文字を落とし長さを抑える。 */
    static String sanitizeForLog(String value) {
        if (value == null) {
            return "null";
        }
        int limit = Math.min(value.length(), 200);
        StringBuilder sb = new StringBuilder(limit);
        for (int i = 0; i < limit; i++) {
            char c = value.charAt(i);
            if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) {
                sb.append('?');
            } else {
                sb.append(c);
            }
        }
        if (value.length() > limit) {
            sb.append("…");
        }
        return sb.toString();
    }

    /** {@code Host} ヘッダ（{@code localhost:8123} や {@code [::1]:8123} の形）を分解する。 */
    private static Authority parseHostHeader(String hostHeader) {
        return parseAuthority(hostHeader, 80);
    }

    private static Authority parseAuthority(String raw, int defaultPort) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String host = raw.trim();
        if (host.indexOf('@') >= 0) {
            return null;
        }
        String name;
        String port;
        if (host.startsWith("[")) {           // IPv6リテラルは [::1]:8123 の形で来る
            int close = host.indexOf(']');
            if (close < 0) {
                return null;
            }
            name = host.substring(1, close);
            String rest = host.substring(close + 1);
            if (!rest.isEmpty() && !rest.startsWith(":")) {
                return null;
            }
            port = rest.startsWith(":") ? rest.substring(1) : "";
        } else {
            int colon = host.indexOf(':');
            name = colon >= 0 ? host.substring(0, colon) : host;
            port = colon >= 0 ? host.substring(colon + 1) : "";
        }
        return authority(name, port.isEmpty() ? defaultPort : parsePort(port));
    }

    /** {@code Origin} ヘッダ（{@code http://localhost:8123} の形）を分解する。 */
    private static Authority parseOrigin(String origin) {
        URI uri;
        try {
            uri = new URI(origin.trim());
        } catch (Exception e) {
            return null;   // "null"（サンドボックス内のページ）などはここで落ちる
        }
        String scheme = uri.getScheme();
        // このローカルサーバは平文 HTTP のみ。https:// や file://、拡張機能スキームは画面のオリジンではない
        if (scheme == null || !scheme.equalsIgnoreCase("http")) {
            return null;
        }
        int defaultPort = 80;
        String name = uri.getHost();
        if (name == null) {
            // java.net.URI は 127.1 のような短縮IPv4表記で getHost() が null になるため、
            // パスやユーザー情報の無い純粋な authority のみ Host と同じ規則で分解する。
            if (uri.getRawUserInfo() != null
                    || (uri.getRawPath() != null && !uri.getRawPath().isEmpty())
                    || uri.getRawQuery() != null
                    || uri.getRawFragment() != null) {
                return null;
            }
            return parseAuthority(uri.getRawAuthority(), defaultPort);
        }
        if (name.startsWith("[") && name.endsWith("]")) {   // URI#getHost は括弧付きで返す
            name = name.substring(1, name.length() - 1);
        }
        return authority(name, uri.getPort() >= 0 ? uri.getPort() : defaultPort);
    }

    private static Authority authority(String name, int port) {
        if (name.isEmpty() || port < 1 || port > 65535) {
            return null;
        }
        return new Authority(name.toLowerCase(Locale.ROOT), port);
    }

    private static int parsePort(String port) {
        try {
            return Integer.parseInt(port);
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    /**
     * ホスト名がこのマシン自身を指すか。
     *
     * 名前解決は絶対にしない。{@code evil.example} を 127.0.0.1 に向けるのが
     * 攻撃そのものなので、解決してから判定すると意味がなくなる。文字列のまま、
     * ループバックだと分かっている書き方だけを許す。
     */
    private static boolean isLoopbackName(String name) {
        if (name == null || name.isEmpty()) {
            return false;
        }
        String host = name.toLowerCase(Locale.ROOT);
        // localhost.evil.example のような名前を通さないよう、必ず完全一致で見る
        return host.equals("localhost")
                || host.equals("::1")
                || host.equals("0:0:0:0:0:0:0:1")
                || isIpv4Loopback(host);
    }

    /** 127.0.0.0/8 の数値表記か（{@code 127.0.0.1} と、ブラウザが受ける {@code 127.1} も）。 */
    private static boolean isIpv4Loopback(String host) {
        String[] parts = host.split("\\.", -1);
        if (parts.length < 2 || parts.length > 4) {
            return false;
        }
        for (String part : parts) {
            if (part.isEmpty() || part.length() > 3) {
                return false;
            }
            for (int i = 0; i < part.length(); i++) {
                char c = part.charAt(i);
                if (c < '0' || c > '9') {
                    return false;
                }
            }
            if (Integer.parseInt(part) > 255) {
                return false;
            }
        }
        return parts[0].equals("127");
    }
}
