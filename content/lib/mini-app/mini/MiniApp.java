package mini;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.lang.annotation.Annotation;
import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.RecordComponent;
import java.math.BigDecimal;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 小さなSpring（{@code SpringApplication}）と小さなJakarta EE（{@code MiniJakarta}）が
 * 一緒に使う部品。標準入力を「設定」と「要求」に分け、JSON・設定・入力の検査を受け持つ。
 *
 * <pre>
 * [application.properties]          … 設定ファイルの中身（省略できる）
 * app.greeting.prefix=Hello
 * [環境変数]                         … 環境変数（省略できる）
 * APP_GREETING_PREFIX=Hi
 * [相手の応答]                       … 外のAPIが返すもの（省略できる。MiniRestClient が使う）
 * GET http://menu:9081/items/tea 200 {"name":"tea","price":300}
 * [要求]                            … 1行が1つの要求。上のどれも無ければ、この行も省略できる
 * GET /api/greetings?name=Java
 * POST /api/orders {"item":"coffee","quantity":2}
 * </pre>
 *
 * <p>答えは、1つの要求につき1行。{@code 200 OK {"message":"Hello"}} の形で出す。</p>
 */
public final class MiniApp {

    private static final Map<Integer, String> REASONS = Map.ofEntries(
            Map.entry(200, "OK"), Map.entry(201, "Created"), Map.entry(202, "Accepted"),
            Map.entry(204, "No Content"), Map.entry(400, "Bad Request"),
            Map.entry(401, "Unauthorized"), Map.entry(403, "Forbidden"),
            Map.entry(404, "Not Found"), Map.entry(405, "Method Not Allowed"),
            Map.entry(409, "Conflict"), Map.entry(500, "Internal Server Error"),
            Map.entry(503, "Service Unavailable"));

    /** 1つの要求。 */
    public record Request(String method, String path, Map<String, String> query, String body) {
    }

    /** 要求の内容が正しくないときの例外。400になる。 */
    public static final class BadRequest extends RuntimeException {
        public BadRequest(String message) {
            super(message);
        }
    }

    /** 部品をそろえられず、起動できないときの例外。 */
    public static final class StartupFailure extends RuntimeException {
        public StartupFailure(String message) {
            super(message);
        }
    }

    private static MiniApp input;

    private final Map<String, String> file = new LinkedHashMap<>();
    private final Map<String, String> env = new LinkedHashMap<>();
    private final List<Request> requests = new ArrayList<>();
    private final List<String> remote = new ArrayList<>();

    private MiniApp() {
    }

    /** 標準入力を読む。2回目からは、最初に読んだ内容を返す。 */
    public static MiniApp input() {
        if (input == null) {
            input = new MiniApp();
            input.read();
        }
        return input;
    }

    private void read() {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        String section = "[要求]";
        try {
            for (String line = in.readLine(); line != null; line = in.readLine()) {
                String text = line.strip();
                if (text.isEmpty() || text.startsWith("#")) {
                    continue;
                }
                if (text.startsWith("[")) {
                    section = text;
                } else if (section.equals("[要求]")) {
                    requests.add(parseRequest(text));
                } else if (section.equals("[相手の応答]")) {
                    remote.add(text);
                } else {
                    int eq = text.indexOf('=');
                    if (eq < 0) {
                        throw new IllegalStateException("設定は 名前=値 の形で書きます: " + text);
                    }
                    (section.equals("[環境変数]") ? env : file)
                            .put(text.substring(0, eq).strip(), text.substring(eq + 1).strip());
                }
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static Request parseRequest(String text) {
        String[] parts = text.split(" +", 3);
        if (parts.length < 2) {
            throw new IllegalStateException("要求は GET /path の形で書きます: " + text);
        }
        int q = parts[1].indexOf('?');
        String path = q < 0 ? parts[1] : parts[1].substring(0, q);
        Map<String, String> query = new LinkedHashMap<>();
        if (q >= 0) {
            for (String pair : parts[1].substring(q + 1).split("&")) {
                int eq = pair.indexOf('=');
                query.put(decode(eq < 0 ? pair : pair.substring(0, eq)),
                        eq < 0 ? "" : decode(pair.substring(eq + 1)));
            }
        }
        return new Request(parts[0], path, query, parts.length < 3 ? "" : parts[2].strip());
    }

    private static String decode(String text) {
        return URLDecoder.decode(text, StandardCharsets.UTF_8);
    }

    public List<Request> requests() {
        return requests;
    }

    /** 外のAPIが返す応答の行。 */
    public List<String> remote() {
        return remote;
    }

    public Map<String, String> file() {
        return file;
    }

    public Map<String, String> env() {
        return env;
    }

    // ---------------------------------------------------------------- 結果の出力

    /** 1つの要求への答えを出す。 */
    public static void answer(int status, Object body) {
        String line = status + " " + REASONS.getOrDefault(status, "");
        System.out.println((body == null ? line : line + " " + (body instanceof String s ? s : json(body))).strip());
    }

    /** 本文は返さず、理由だけを添える。本物では、理由はログに出る。 */
    public static void answerWithReason(int status, String reason) {
        System.out.println(status + " " + REASONS.getOrDefault(status, "") + "（" + reason + "）");
    }

    // ---------------------------------------------------------------- クラスを探す

    /** 起点のクラスと同じ場所にあるクラスを、名前の順に全部返す。 */
    public static List<Class<?>> scan(Class<?> main) {
        File dir = new File(main.getProtectionDomain().getCodeSource().getLocation().getPath());
        File[] files = dir.listFiles((d, name) -> name.endsWith(".class") && !name.startsWith("Mini"));
        Map<String, Class<?>> found = new TreeMap<>();
        for (File f : files == null ? new File[0] : files) {
            String name = f.getName().substring(0, f.getName().length() - ".class".length());
            try {
                found.put(name, Class.forName(name, false, main.getClassLoader()));
            } catch (ClassNotFoundException | LinkageError e) {
                throw new IllegalStateException("クラスを読めません: " + name, e);
            }
        }
        return new ArrayList<>(found.values());
    }

    // ---------------------------------------------------------------- URLの照合

    /** 受け持つURLの形と、実際のURLを比べる。合えば {名前} の値、合わなければ null。 */
    public static Map<String, String> match(String template, String path) {
        Matcher names = Pattern.compile("\\{(\\w+)}").matcher(template);
        List<String> found = new ArrayList<>();
        StringBuilder regex = new StringBuilder();
        int from = 0;
        while (names.find()) {
            regex.append(Pattern.quote(template.substring(from, names.start()))).append("([^/]+)");
            found.add(names.group(1));
            from = names.end();
        }
        regex.append(Pattern.quote(template.substring(from)));
        Matcher m = Pattern.compile(regex.toString()).matcher(path);
        if (!m.matches()) {
            return null;
        }
        Map<String, String> values = new LinkedHashMap<>();
        for (int i = 0; i < found.size(); i++) {
            values.put(found.get(i), decode(m.group(i + 1)));
        }
        return values;
    }

    /** URLの部品を、/ が1つになるようにつなぐ。 */
    public static String join(String... parts) {
        StringBuilder path = new StringBuilder();
        for (String part : parts) {
            String p = part.replaceAll("^/+|/+$", "");
            if (!p.isEmpty()) {
                path.append('/').append(p);
            }
        }
        return path.isEmpty() ? "/" : path.toString();
    }

    // ---------------------------------------------------------------- 値の変換

    /** 文字列を、受け取る側の型に直す。 */
    @SuppressWarnings({"unchecked", "rawtypes"})
    public static Object convert(String name, Object value, Class<?> type) {
        if (value == null) {
            if (type == int.class || type == long.class) {
                return type == int.class ? (Object) 0 : (Object) 0L;
            }
            return type == boolean.class ? false : null;
        }
        String text = value.toString();
        try {
            if (type == String.class || type == Object.class) {
                return text;
            }
            if (type == int.class || type == Integer.class) {
                return Integer.parseInt(text);
            }
            if (type == long.class || type == Long.class) {
                return Long.parseLong(text);
            }
            if (type == boolean.class || type == Boolean.class) {
                return Boolean.parseBoolean(text);
            }
            if (type == BigDecimal.class) {
                return new BigDecimal(text);
            }
            if (type.isEnum()) {
                return Enum.valueOf((Class<Enum>) type, text);
            }
        } catch (IllegalArgumentException e) {
            throw new BadRequest(name + ": 値の形が違います");
        }
        throw new IllegalStateException("この教材では受け取れない型です: " + type.getSimpleName());
    }

    /** 本文のJSONを、recordに直す。無い項目は null（数は0）になる。 */
    public static Object fromJson(String body, Class<?> type) {
        if (!type.isRecord()) {
            throw new IllegalStateException("本文は record で受け取ります: " + type.getSimpleName());
        }
        Map<String, Object> values = parseFlatJson(body);
        RecordComponent[] components = type.getRecordComponents();
        Object[] arguments = new Object[components.length];
        Class<?>[] types = new Class<?>[components.length];
        for (int i = 0; i < components.length; i++) {
            types[i] = components[i].getType();
            arguments[i] = convert(components[i].getName(), values.get(components[i].getName()), types[i]);
        }
        try {
            var constructor = type.getDeclaredConstructor(types);
            constructor.setAccessible(true);
            return constructor.newInstance(arguments);
        } catch (ReflectiveOperationException e) {
            throw new BadRequest("本文を読めません");
        }
    }

    private static final Pattern PAIR = Pattern.compile(
            "\\s*\"([^\"]+)\"\\s*:\\s*(?:\"([^\"]*)\"|(-?\\d+(?:\\.\\d+)?|true|false)|(null))\\s*(,|$)");

    private static Map<String, Object> parseFlatJson(String body) {
        if (!body.startsWith("{") || !body.endsWith("}")) {
            throw new BadRequest("本文がJSONではありません");
        }
        String inner = body.substring(1, body.length() - 1);
        Map<String, Object> values = new LinkedHashMap<>();
        Matcher m = PAIR.matcher(inner);
        int at = 0;
        while (at < inner.length() && !inner.substring(at).isBlank()) {
            if (!m.find(at) || m.start() != at) {
                throw new BadRequest("本文がJSONではありません");
            }
            values.put(m.group(1), m.group(4) != null ? null : m.group(2) != null ? m.group(2) : m.group(3));
            at = m.end();
        }
        return values;
    }

    /** 値をJSONにする。 */
    public static String json(Object value) {
        if (value == null) {
            return "null";
        }
        if (value instanceof Number || value instanceof Boolean) {
            return value.toString();
        }
        if (value instanceof Collection<?> list) {
            return "[" + String.join(",", list.stream().map(MiniApp::json).toList()) + "]";
        }
        Map<String, Object> fields = new LinkedHashMap<>();
        if (value instanceof Map<?, ?> map) {
            map.forEach((k, v) -> fields.put(String.valueOf(k), v));
        } else if (value.getClass().isRecord()) {
            for (RecordComponent c : value.getClass().getRecordComponents()) {
                try {
                    c.getAccessor().setAccessible(true);
                    fields.put(c.getName(), c.getAccessor().invoke(value));
                } catch (ReflectiveOperationException e) {
                    throw new IllegalStateException(e);
                }
            }
        } else {
            return '"' + value.toString().replace("\\", "\\\\").replace("\"", "\\\"") + '"';
        }
        List<String> pairs = new ArrayList<>();
        fields.forEach((k, v) -> pairs.add('"' + k + "\":" + json(v)));
        return "{" + String.join(",", pairs) + "}";
    }

    // ---------------------------------------------------------------- 入力の検査

    /** recordの項目に付いた制約を全部調べる。 */
    public static List<String> validate(Object bean) {
        List<String> errors = new ArrayList<>();
        if (bean == null || !bean.getClass().isRecord()) {
            return errors;
        }
        for (RecordComponent c : bean.getClass().getRecordComponents()) {
            try {
                c.getAccessor().setAccessible(true);
                errors.addAll(check(c.getName(), c.getAccessor().invoke(bean), c));
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException(e);
            }
        }
        return errors;
    }

    /** 1つの値に付いた制約を調べる。 */
    public static List<String> check(String name, Object value, AnnotatedElement at) {
        List<String> errors = new ArrayList<>();
        String text = value instanceof CharSequence s ? s.toString() : null;
        Number number = value instanceof Number n ? n : null;
        for (Annotation a : at.getAnnotations()) {
            boolean bad = switch (a) {
                case NotBlank n -> text == null || text.isBlank();
                case Size s -> text != null && (text.length() < s.min() || text.length() > s.max());
                case Min m -> number != null && number.longValue() < m.value();
                case Max m -> number != null && number.longValue() > m.value();
                case Email e -> text != null && !text.isBlank() && !text.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+");
                default -> false;
            };
            if (bad) {
                errors.add(name + ": " + message(a));
            }
        }
        return errors;
    }

    private static String message(Annotation a) {
        try {
            return (String) a.annotationType().getMethod("message").invoke(a);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}
