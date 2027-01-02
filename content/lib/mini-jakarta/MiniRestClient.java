import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.ProcessingException;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import mini.MiniApp;
import mini.MiniApp.StartupFailure;
import org.eclipse.microprofile.faulttolerance.CircuitBreaker;
import org.eclipse.microprofile.faulttolerance.Fallback;
import org.eclipse.microprofile.faulttolerance.Retry;
import org.eclipse.microprofile.faulttolerance.Timeout;
import org.eclipse.microprofile.faulttolerance.exceptions.CircuitBreakerOpenException;
import org.eclipse.microprofile.faulttolerance.exceptions.TimeoutException;

import java.lang.annotation.Annotation;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.lang.reflect.Proxy;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 学習用の小さなMicroProfile Rest ClientとFault Tolerance。
 * インターフェースの注釈を読む代理（動的プロキシ）を作り、入力に書かれた応答を返す。
 *
 * <p>本物とちがうところ: 通信はせず、{@code [相手の応答]} の行を上から順に使う（最後の1行は何度でも使う）。
 * 時間は計算するだけで、実際には待たない。Fault Toleranceの注釈は、このインターフェースのメソッドでだけ働く。</p>
 */
final class MiniRestClient implements InvocationHandler {

    /** 相手が返す応答。status が0なら、つながらない。 */
    private record Scripted(String call, long millis, int status, String body) {
    }

    /** 回路の状態。呼んだ結果を、新しいものから何件か覚える。 */
    private static final class Circuit {
        private final Deque<Boolean> recentFailures = new ArrayDeque<>();
        private boolean open;
        private long openedAt;
        private int successes;
    }

    private static final Map<String, Deque<Scripted>> SCRIPT = new LinkedHashMap<>();
    /** 計算上の時計（ミリ秒）。 */
    private static long clock;

    private final Class<?> api;
    private final String baseUrl;
    private final Map<Method, Circuit> circuits = new LinkedHashMap<>();

    private MiniRestClient(Class<?> api, String baseUrl) {
        this.api = api;
        this.baseUrl = baseUrl;
    }

    static Object create(Class<?> api, String baseUrl) {
        if (SCRIPT.isEmpty()) {
            MiniApp.input().remote().forEach(MiniRestClient::script);
        }
        for (Method m : api.getMethods()) {
            Fallback fallback = m.getAnnotation(Fallback.class);
            if (fallback != null) {
                fallbackOf(api, m, fallback);   // 名前や引数の間違いに、起動するときに気づけるようにする
            }
        }
        return Proxy.newProxyInstance(api.getClassLoader(), new Class<?>[]{api}, new MiniRestClient(api, baseUrl));
    }

    /** 時間を進める。要求の代わりに {@code WAIT 5000} と書くと、ここに来る。 */
    static void waitMillis(long millis) {
        clock += millis;
    }

    /** {@code GET http://… 2000ms 200 {…}} の形。時間は省略できる。状態の代わりに - と書くと、つながらない。 */
    private static void script(String line) {
        String[] p = line.split(" +", 3);
        long millis = 0;
        String rest = p[2];
        if (rest.matches("\\d+ms\\b.*")) {
            millis = Long.parseLong(rest.substring(0, rest.indexOf("ms")));
            rest = rest.substring(rest.indexOf("ms") + 2).strip();
        }
        String[] answer = rest.split(" +", 2);
        String call = p[0] + " " + p[1];
        SCRIPT.computeIfAbsent(call, k -> new ArrayDeque<>()).add(new Scripted(call, millis,
                answer[0].equals("-") ? 0 : Integer.parseInt(answer[0]), answer.length > 1 ? answer[1] : ""));
    }

    // ---------------------------------------------------------------- Fault Tolerance

    /** 外側から Fallback → Retry → CircuitBreaker → Timeout の順。 */
    @Override
    public Object invoke(Object proxy, Method method, Object[] arguments) throws Throwable {
        if (method.getDeclaringClass() == Object.class) {
            return switch (method.getName()) {
                case "toString" -> api.getSimpleName() + "のクライアント";
                case "hashCode" -> System.identityHashCode(proxy);
                default -> proxy == arguments[0];
            };
        }
        if (method.isDefault()) {
            return InvocationHandler.invokeDefault(proxy, method, arguments);
        }
        try {
            return withRetry(method, arguments);
        } catch (RuntimeException e) {
            Fallback fallback = method.getAnnotation(Fallback.class);
            if (fallback == null) {
                throw e;
            }
            return InvocationHandler.invokeDefault(proxy, fallbackOf(api, method, fallback), arguments);
        }
    }

    private static Method fallbackOf(Class<?> api, Method method, Fallback fallback) {
        try {
            Method m = api.getMethod(fallback.fallbackMethod(), method.getParameterTypes());
            if (m.isDefault() && m.getReturnType() == method.getReturnType()) {
                return m;
            }
        } catch (NoSuchMethodException e) {
            // 下で知らせる
        }
        throw new StartupFailure("@Fallback の " + fallback.fallbackMethod() + " が見つかりません。"
                + method.getName() + " と引数も戻り値も同じ default メソッドが要ります");
    }

    private Object withRetry(Method method, Object[] arguments) {
        Retry retry = method.getAnnotation(Retry.class);
        for (int attempt = 0; ; attempt++) {
            try {
                return withCircuit(method, arguments);
            } catch (RuntimeException e) {
                if (retry == null || attempt >= retry.maxRetries() || matches(retry.abortOn(), e)
                        || !matches(retry.retryOn(), e)) {
                    throw e;
                }
                clock += retry.delay();
            }
        }
    }

    private static boolean matches(Class<? extends Throwable>[] types, Throwable e) {
        return Arrays.stream(types).anyMatch(t -> t.isInstance(e));
    }

    private Object withCircuit(Method method, Object[] arguments) {
        CircuitBreaker breaker = method.getAnnotation(CircuitBreaker.class);
        if (breaker == null) {
            return call(method, arguments);
        }
        Circuit circuit = circuits.computeIfAbsent(method, m -> new Circuit());
        if (circuit.open && clock - circuit.openedAt < breaker.delay()) {
            System.out.println("  （回路が開いているので、相手を呼ばない）");
            throw new CircuitBreakerOpenException(method.getName() + " の回路が開いています");
        }
        boolean failed = true;
        try {
            Object result = call(method, arguments);
            failed = false;
            return result;
        } finally {
            record(circuit, breaker, failed);
        }
    }

    private static void record(Circuit circuit, CircuitBreaker breaker, boolean failed) {
        if (circuit.open) {   // 試しに呼んだ結果で、閉じるか、もう一度開くかを決める
            circuit.successes = failed ? 0 : circuit.successes + 1;
            if (failed) {
                circuit.openedAt = clock;
            } else if (circuit.successes >= breaker.successThreshold()) {
                circuit.open = false;
                circuit.recentFailures.clear();
            }
            return;
        }
        circuit.recentFailures.addLast(failed);
        if (circuit.recentFailures.size() > breaker.requestVolumeThreshold()) {
            circuit.recentFailures.removeFirst();
        }
        long failures = circuit.recentFailures.stream().filter(f -> f).count();
        if (circuit.recentFailures.size() == breaker.requestVolumeThreshold()
                && failures >= breaker.failureRatio() * breaker.requestVolumeThreshold()) {
            circuit.open = true;
            circuit.openedAt = clock;
            circuit.successes = 0;
        }
    }

    // ---------------------------------------------------------------- 呼び出し

    private Object call(Method method, Object[] arguments) {
        String call = callOf(method, arguments);
        Deque<Scripted> answers = SCRIPT.get(call);
        Scripted answer = answers == null ? new Scripted(call, 0, 0, "")
                : answers.size() > 1 ? answers.removeFirst() : answers.getFirst();
        Timeout timeout = method.getAnnotation(Timeout.class);
        if (timeout != null && answer.millis() > timeout.value()) {
            clock += timeout.value();
            System.out.println("  → " + call + " … " + timeout.value() + "msで待つのをやめた");
            throw new TimeoutException(timeout.value() + "msを過ぎました");
        }
        clock += answer.millis();
        String waited = answer.millis() == 0 ? "" : "（" + answer.millis() + "ms）";
        System.out.println("  → " + call + " … " + (answer.status() == 0 ? "つながらない" : answer.status()) + waited);
        if (answer.status() == 0) {
            throw new ProcessingException("つながりません: " + call);
        }
        if (answer.status() >= 400) {
            throw new WebApplicationException("HTTP " + answer.status(), answer.status());
        }
        return method.getReturnType() == void.class ? null
                : MiniApp.fromJson(answer.body(), method.getReturnType());
    }

    private String callOf(Method method, Object[] arguments) {
        String verb = null;
        for (Class<? extends Annotation> a : List.of(GET.class, POST.class, PUT.class, DELETE.class)) {
            if (method.isAnnotationPresent(a)) {
                verb = a.getSimpleName();
            }
        }
        if (verb == null) {
            throw new IllegalStateException(api.getSimpleName() + "." + method.getName() + " に @GET などがありません");
        }
        Path root = api.getAnnotation(Path.class);
        Path own = method.getAnnotation(Path.class);
        String path = MiniApp.join(root == null ? "" : root.value(), own == null ? "" : own.value());
        List<String> query = new ArrayList<>();
        Parameter[] parameters = method.getParameters();
        for (int i = 0; i < parameters.length; i++) {
            PathParam inPath = parameters[i].getAnnotation(PathParam.class);
            QueryParam inQuery = parameters[i].getAnnotation(QueryParam.class);
            if (inPath != null) {
                path = path.replace("{" + inPath.value() + "}", String.valueOf(arguments[i]));
            } else if (inQuery != null && arguments[i] != null) {
                query.add(inQuery.value() + "=" + arguments[i]);
            }
        }
        return verb + " " + baseUrl.replaceAll("/+$", "") + path
                + (query.isEmpty() ? "" : "?" + String.join("&", query));
    }
}
