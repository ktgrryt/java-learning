import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.context.Dependent;
import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.ApplicationPath;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;
import jakarta.ws.rs.ext.Provider;
import mini.MiniApp;
import mini.MiniApp.BadRequest;
import mini.MiniApp.Request;
import mini.MiniApp.StartupFailure;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.eclipse.microprofile.health.HealthCheck;
import org.eclipse.microprofile.health.HealthCheckResponse;
import org.eclipse.microprofile.health.Liveness;
import org.eclipse.microprofile.health.Readiness;
import org.eclipse.microprofile.rest.client.inject.RegisterRestClient;
import org.eclipse.microprofile.rest.client.inject.RestClient;

import java.lang.annotation.Annotation;
import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 学習用の小さなJakarta EE / MicroProfile。Open LibertyやQuarkusの代わりに、
 * {@code @Path} のクラスなどを見つけて動かす。注釈の名前と書き方は本物と同じ。
 *
 * <p>標準入力の1行を1つの要求として扱い、答えを1行ずつ標準出力に出す（書き方は {@link MiniApp}）。
 * 本物に {@code main} は要らない。この教材では {@code MiniJakarta.run(Main.class)} が起動の代わりになる。</p>
 *
 * <p>本物とちがうところ: DB・認証・トランザクションは無い。JSONは平らなrecordだけ。
 * {@code @RequestScoped} の部品は、受け取る場所ごとに新しく作る。</p>
 */
public final class MiniJakarta {

    /** 要求を受け持つメソッド。 */
    private record Route(String verb, String path, Class<?> resource, Method method) {
    }

    private final MiniApp input = MiniApp.input();
    private final Map<String, String> settings = new LinkedHashMap<>();
    private final List<Class<?>> beans = new ArrayList<>();
    private final Map<Class<?>, Object> shared = new LinkedHashMap<>();
    private final List<Class<?>> creating = new ArrayList<>();
    private final List<Route> routes = new ArrayList<>();

    private MiniJakarta() {
    }

    /** mainと同じ場所にあるクラスを集めて起動し、標準入力の要求に順に答える。 */
    public static void run(Class<?> main) {
        MiniJakarta app = new MiniJakarta();
        try {
            app.start(main);
        } catch (StartupFailure e) {
            System.out.println("起動できませんでした: " + e.getMessage());
            return;
        }
        for (Request request : app.input.requests()) {
            app.handle(request);
        }
    }

    // ---------------------------------------------------------------- 起動

    private void start(Class<?> main) {
        readSettings();
        String root = "";
        List<Class<?>> classes = MiniApp.scan(main);
        for (Class<?> type : classes) {
            if (type.isAnnotationPresent(ApplicationPath.class)) {
                root = type.getAnnotation(ApplicationPath.class).value();
            }
            if (isBean(type)) {
                beans.add(type);
            }
        }
        for (Class<?> type : beans) {
            if (type.isAnnotationPresent(Path.class)) {
                registerRoutes(root, type);
            }
            instance(type);   // 足りない部品や設定に、起動するときに気づけるようにする
        }
    }

    private static boolean isBean(Class<?> type) {
        // Rest Clientのインターフェースにも @Path が付くが、要求を受け持つ側ではない
        return !type.isAnnotationPresent(RegisterRestClient.class) && List.of(Path.class, Provider.class, ApplicationScoped.class, RequestScoped.class, Dependent.class,
                Liveness.class, Readiness.class, ConfigMapping.class).stream().anyMatch(type::isAnnotationPresent);
    }

    /** Quarkusの %prod. のような行は、今の環境のものだけを、何も付けない行より優先して使う。 */
    private void readSettings() {
        String profile = input.env().getOrDefault("QUARKUS_PROFILE", "prod");
        input.file().forEach((name, value) -> {
            if (!name.startsWith("%")) {
                settings.putIfAbsent(name, value);
            }
        });
        input.file().forEach((name, value) -> {
            if (name.startsWith("%" + profile + ".")) {
                settings.put(name.substring(profile.length() + 2), value);
            }
        });
    }

    private void registerRoutes(String root, Class<?> type) {
        List<Method> methods = new ArrayList<>(List.of(type.getDeclaredMethods()));
        methods.sort(Comparator.comparing(Method::getName));
        for (Method m : methods) {
            for (Class<? extends Annotation> verb : List.of(GET.class, POST.class, PUT.class, DELETE.class)) {
                if (m.isAnnotationPresent(verb)) {
                    Path path = m.getAnnotation(Path.class);
                    routes.add(new Route(verb.getSimpleName(), MiniApp.join(root,
                            type.getAnnotation(Path.class).value(), path == null ? "" : path.value()), type, m));
                }
            }
        }
    }

    // ---------------------------------------------------------------- 部品を作る

    private Object instance(Class<?> type) {
        boolean once = type.isAnnotationPresent(ApplicationScoped.class)
                || type.isAnnotationPresent(Provider.class) || type.isAnnotationPresent(ConfigMapping.class);
        Object made = once ? shared.get(type) : null;
        if (made == null) {
            made = create(type);
            if (once) {
                shared.put(type, made);
            }
        }
        return made;
    }

    private Object beanOf(Class<?> type, String neededBy) {
        List<Class<?>> found = beans.stream().filter(type::isAssignableFrom).toList();
        if (found.isEmpty()) {
            throw new StartupFailure(neededBy + " が必要とする " + type.getSimpleName() + " の部品が見つかりません");
        }
        if (found.size() > 1) {
            throw new StartupFailure(type.getSimpleName() + " の部品が" + found.size() + "つあり、どれを使うか決まりません");
        }
        return instance(found.get(0));
    }

    private Object create(Class<?> type) {
        if (type.isAnnotationPresent(ConfigMapping.class)) {
            return configMapping(type);
        }
        if (creating.contains(type)) {
            throw new StartupFailure(type.getSimpleName() + " が、めぐりめぐって自分自身を必要としています");
        }
        creating.add(type);
        try {
            Constructor<?> chosen = null;
            for (Constructor<?> c : type.getDeclaredConstructors()) {
                if (c.isAnnotationPresent(Inject.class) || (chosen == null && c.getParameterCount() == 0)) {
                    chosen = c;
                }
            }
            if (chosen == null) {
                throw new StartupFailure(type.getSimpleName() + " の、引数のあるコンストラクタに @Inject がありません");
            }
            Parameter[] parameters = chosen.getParameters();
            Object[] values = new Object[parameters.length];
            for (int i = 0; i < values.length; i++) {
                values[i] = injected(parameters[i], parameters[i].getType(), type);
            }
            chosen.setAccessible(true);
            Object made = chosen.newInstance(values);
            for (Field f : type.getDeclaredFields()) {
                if (f.isAnnotationPresent(Inject.class) || f.isAnnotationPresent(ConfigProperty.class)) {
                    f.setAccessible(true);
                    f.set(made, injected(f, f.getType(), type));
                }
            }
            return made;
        } catch (InvocationTargetException e) {
            throw new StartupFailure(type.getSimpleName() + " を作る途中で " + e.getCause());
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        } finally {
            creating.remove(creating.size() - 1);
        }
    }

    private Object injected(AnnotatedElement at, Class<?> type, Class<?> owner) {
        ConfigProperty config = at.getAnnotation(ConfigProperty.class);
        if (at.isAnnotationPresent(RestClient.class)) {
            return shared.computeIfAbsent(type, this::restClient);
        }
        if (config == null) {
            return beanOf(type, owner.getSimpleName());
        }
        boolean none = config.defaultValue().equals(ConfigProperty.UNCONFIGURED);
        return setting(config.name(), none ? null : config.defaultValue(), type);
    }

    /** インターフェースから、外のAPIを呼ぶ部品を作る。 */
    private Object restClient(Class<?> type) {
        RegisterRestClient register = type.getAnnotation(RegisterRestClient.class);
        if (register == null) {
            throw new StartupFailure(type.getSimpleName() + " に @RegisterRestClient がありません");
        }
        String key = register.configKey().isEmpty() ? type.getName() : register.configKey();
        String fallback = register.baseUri().isEmpty() ? null : register.baseUri();
        return MiniRestClient.create(type, (String) setting(key + "/mp-rest/url", fallback, String.class));
    }

    // ---------------------------------------------------------------- 設定

    /** 環境変数が、設定ファイルより優先される。どちらにも無ければ既定値。 */
    private Object setting(String name, String fallback, Class<?> type) {
        String value = input.env().get(name.replaceAll("[^A-Za-z0-9]", "_").toUpperCase(Locale.ROOT));
        if (value == null) {
            value = settings.getOrDefault(name, fallback);
        }
        if (value == null || value.isEmpty()) {
            throw new StartupFailure("設定 " + name + " がありません");
        }
        try {
            return MiniApp.convert(name, value, type);
        } catch (BadRequest e) {
            throw new StartupFailure(e.getMessage());
        }
    }

    private Object configMapping(Class<?> type) {
        Map<String, Object> values = new LinkedHashMap<>();
        for (Method m : type.getDeclaredMethods()) {
            WithDefault fallback = m.getAnnotation(WithDefault.class);
            String name = m.getName().replaceAll("([A-Z])", "-$1").toLowerCase(Locale.ROOT);
            values.put(m.getName(), setting(type.getAnnotation(ConfigMapping.class).prefix() + "." + name,
                    fallback == null ? null : fallback.value(), m.getReturnType()));
        }
        return Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type},
                (proxy, method, arguments) -> values.get(method.getName()));
    }

    // ---------------------------------------------------------------- 要求に答える

    private void handle(Request request) {
        if (request.method().equals("WAIT")) {   // 要求ではなく、時間を進める印
            MiniRestClient.waitMillis(Long.parseLong(request.path()));
            return;
        }
        if (request.path().matches("(/q)?/health(/ready|/live)?")) {
            health(request.path());
            return;
        }
        Route route = null;
        Map<String, String> path = Map.of();
        boolean pathExists = false;
        for (Route r : routes) {
            Map<String, String> matched = MiniApp.match(r.path(), request.path());
            if (matched == null) {
                continue;
            }
            pathExists = true;
            // {id} より、文字どおりのURLを優先する
            if (r.verb().equals(request.method()) && (route == null || matched.size() < path.size())) {
                route = r;
                path = matched;
            }
        }
        if (route == null) {
            MiniApp.answerWithReason(pathExists ? 405 : 404,
                    request.method() + " " + request.path() + " を受け持つメソッドが無い");
            return;
        }
        try {
            Object[] arguments = arguments(route.method(), request, path);
            route.method().setAccessible(true);
            respond(route.method().invoke(instance(route.resource()), arguments));
        } catch (BadRequest e) {
            MiniApp.answerWithReason(400, e.getMessage());
        } catch (InvocationTargetException e) {
            handleException(e.getCause());
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void respond(Object result) {
        if (result instanceof Response response) {
            MiniApp.answer(response.getStatus(), response.getEntity());
        } else {
            MiniApp.answer(result == null ? 204 : 200, result);
        }
    }

    private static Object[] arguments(Method method, Request request, Map<String, String> path) {
        Parameter[] parameters = method.getParameters();
        Object[] values = new Object[parameters.length];
        List<String> errors = new ArrayList<>();
        for (int i = 0; i < values.length; i++) {
            Parameter p = parameters[i];
            QueryParam query = p.getAnnotation(QueryParam.class);
            PathParam variable = p.getAnnotation(PathParam.class);
            DefaultValue fallback = p.getAnnotation(DefaultValue.class);
            String name = query != null ? query.value() : variable != null ? variable.value() : p.getName();
            if (query == null && variable == null) {
                values[i] = MiniApp.fromJson(request.body(), p.getType());
                if (p.isAnnotationPresent(Valid.class)) {
                    errors.addAll(MiniApp.validate(values[i]));
                }
            } else {
                String text = (query != null ? request.query() : path).get(name);
                values[i] = MiniApp.convert(name, text == null && fallback != null ? fallback.value() : text, p.getType());
            }
            errors.addAll(MiniApp.check(name, values[i], p));
        }
        if (!errors.isEmpty()) {
            throw new BadRequest(String.join("、", errors));
        }
        return values;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private void handleException(Throwable error) {
        Class<?> best = null;
        int bestDistance = Integer.MAX_VALUE;
        for (Class<?> type : beans) {
            if (!type.isAnnotationPresent(Provider.class) || !ExceptionMapper.class.isAssignableFrom(type)) {
                continue;
            }
            for (Method m : type.getDeclaredMethods()) {
                if (m.getName().equals("toResponse") && !m.isBridge() && m.getParameterTypes()[0].isInstance(error)) {
                    int distance = 0;
                    for (Class<?> c = error.getClass(); c != m.getParameterTypes()[0]; c = c.getSuperclass()) {
                        distance++;
                    }
                    if (distance < bestDistance) {
                        best = type;
                        bestDistance = distance;
                    }
                }
            }
        }
        if (best == null && error instanceof WebApplicationException e) {
            respond(e.getResponse());
        } else if (best == null) {
            MiniApp.answerWithReason(500, error.toString());
        } else {
            respond(((ExceptionMapper) instance(best)).toResponse(error));
        }
    }

    private void health(String path) {
        List<Object> checks = new ArrayList<>();
        boolean up = true;
        for (Class<?> type : beans) {
            boolean wanted = path.endsWith("/ready") ? type.isAnnotationPresent(Readiness.class)
                    : path.endsWith("/live") ? type.isAnnotationPresent(Liveness.class)
                    : type.isAnnotationPresent(Readiness.class) || type.isAnnotationPresent(Liveness.class);
            if (wanted && instance(type) instanceof HealthCheck check) {
                HealthCheckResponse r = check.call();
                up &= r.getStatus() == HealthCheckResponse.Status.UP;
                Map<String, Object> one = new LinkedHashMap<>();
                one.put("name", r.getName());
                one.put("status", r.getStatus());
                checks.add(one);
            }
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", up ? "UP" : "DOWN");
        body.put("checks", checks);
        MiniApp.answer(up ? 200 : 503, body);
    }
}
