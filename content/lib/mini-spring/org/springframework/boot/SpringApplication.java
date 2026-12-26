package org.springframework.boot;

import jakarta.validation.Valid;
import mini.MiniApp;
import mini.MiniApp.BadRequest;
import mini.MiniApp.Request;
import mini.MiniApp.StartupFailure;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Repository;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.lang.annotation.Annotation;
import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.lang.reflect.RecordComponent;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 学習用の小さなSpring Boot。注釈の名前と書き方は本物と同じ。
 *
 * <p>本物はポートを開いてHTTPの要求を待つ。この教材では、標準入力の1行を1つの要求として扱い、
 * 答えを1行ずつ標準出力に出す（書き方は {@link MiniApp}）。部品は、起点のクラスと同じ場所から探す。</p>
 *
 * <p>本物とちがうところ: 認証・DB・トランザクションは無い。部品はどれも1つだけ作って使い回す。
 * JSONは平らなrecordだけ。{@code @AutoConfiguration} は、一覧のファイルに書かなくても見つける。</p>
 */
public final class SpringApplication {

    private static final List<Class<? extends Annotation>> STEREOTYPES = List.of(
            RestController.class, RestControllerAdvice.class, Component.class, Service.class,
            Repository.class, Configuration.class, SpringBootApplication.class);

    /** 登録された部品の作り方。methodがあれば @Bean のメソッド、無ければコンストラクタで作る。 */
    private record Definition(Class<?> type, Class<?> owner, Method method) {
    }

    /** 要求を受け持つメソッド。 */
    private record Route(String verb, String path, Class<?> controller, Method method) {
    }

    private final MiniApp input = MiniApp.input();
    private final List<Definition> definitions = new ArrayList<>();
    private final Map<Definition, Object> beans = new LinkedHashMap<>();
    private final List<Class<?>> creating = new ArrayList<>();
    private final List<Route> routes = new ArrayList<>();

    private SpringApplication() {
    }

    /** アプリを起動し、標準入力の要求に順に答える。 */
    public static void run(Class<?> main, String... args) {
        SpringApplication app = new SpringApplication();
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
        if (!main.isAnnotationPresent(SpringBootApplication.class)) {
            throw new StartupFailure(main.getSimpleName() + " に @SpringBootApplication がありません");
        }
        List<Class<?>> classes = MiniApp.scan(main);
        for (Class<?> type : classes) {
            boolean properties = type.isAnnotationPresent(ConfigurationProperties.class)
                    && main.isAnnotationPresent(ConfigurationPropertiesScan.class);
            if (properties || STEREOTYPES.stream().anyMatch(type::isAnnotationPresent)) {
                definitions.add(new Definition(type, type, null));
            }
        }
        // 利用者の部品がそろってから、自動構成を調べる
        for (Class<?> type : classes) {
            if (type.isAnnotationPresent(Configuration.class) || type.isAnnotationPresent(SpringBootApplication.class)) {
                registerBeanMethods(type);
            }
        }
        for (Class<?> type : classes) {
            if (type.isAnnotationPresent(AutoConfiguration.class) && propertyMatches(type)) {
                definitions.add(new Definition(type, type, null));
                registerBeanMethods(type);
            }
        }
        for (Definition d : List.copyOf(definitions)) {
            bean(d);
        }
        for (Definition d : definitions) {
            if (d.type().isAnnotationPresent(RestController.class)) {
                registerRoutes(d.type());
            }
        }
    }

    private void registerBeanMethods(Class<?> type) {
        for (Method m : methods(type)) {
            if (!m.isAnnotationPresent(Bean.class) || !propertyMatches(m)) {
                continue;
            }
            if (m.isAnnotationPresent(ConditionalOnMissingBean.class) && !candidates(m.getReturnType()).isEmpty()) {
                continue;   // 同じ型の部品がもうあるので、引き下がる
            }
            definitions.add(new Definition(m.getReturnType(), type, m));
        }
    }

    private boolean propertyMatches(AnnotatedElement at) {
        ConditionalOnProperty c = at.getAnnotation(ConditionalOnProperty.class);
        if (c == null) {
            return true;
        }
        for (String name : c.name().length > 0 ? c.name() : c.value()) {
            String value = property(name);
            if (value == null || (c.havingValue().isEmpty()
                    ? value.equalsIgnoreCase("false") : !value.equalsIgnoreCase(c.havingValue()))) {
                return false;
            }
        }
        return true;
    }

    private void registerRoutes(Class<?> type) {
        RequestMapping base = type.getAnnotation(RequestMapping.class);
        String prefix = base == null ? "" : first(base.value());
        for (Method m : methods(type)) {
            for (Annotation a : m.getAnnotations()) {
                String[] path = switch (a) {
                    case GetMapping g -> g.value();
                    case PostMapping p -> p.value();
                    case PutMapping p -> p.value();
                    case DeleteMapping d -> d.value();
                    default -> null;
                };
                if (path != null) {
                    String verb = a.annotationType().getSimpleName().replace("Mapping", "").toUpperCase(Locale.ROOT);
                    routes.add(new Route(verb, MiniApp.join(prefix, first(path)), type, m));
                }
            }
        }
    }

    private static String first(String[] values) {
        return values.length == 0 ? "" : values[0];
    }

    /** コンパイラが並べる順に左右されないように、名前の順にする。 */
    private static List<Method> methods(Class<?> type) {
        List<Method> all = new ArrayList<>(List.of(type.getDeclaredMethods()));
        all.removeIf(Method::isSynthetic);
        all.sort(java.util.Comparator.comparing(Method::getName));
        return all;
    }

    // ---------------------------------------------------------------- 部品を作る

    private List<Definition> candidates(Class<?> type) {
        return definitions.stream().filter(d -> type.isAssignableFrom(d.type())).toList();
    }

    private Object beanOf(Class<?> type, String neededBy) {
        List<Definition> found = candidates(type);
        if (found.isEmpty()) {
            throw new StartupFailure(neededBy + " が必要とする " + type.getSimpleName() + " の部品が見つかりません");
        }
        if (found.size() > 1) {
            throw new StartupFailure(type.getSimpleName() + " の部品が" + found.size() + "つあり、どれを使うか決まりません");
        }
        return bean(found.get(0));
    }

    private Object bean(Definition d) {
        Object made = beans.get(d);
        if (made != null) {
            return made;
        }
        if (d.method() == null && creating.contains(d.type())) {
            throw new StartupFailure(d.type().getSimpleName() + " が、めぐりめぐって自分自身を必要としています");
        }
        creating.add(d.type());
        try {
            made = d.method() != null ? callBeanMethod(d)
                    : d.type().isAnnotationPresent(ConfigurationProperties.class) ? bindProperties(d.type())
                    : construct(d.type());
        } finally {
            creating.remove(creating.size() - 1);
        }
        beans.put(d, made);
        return made;
    }

    private Object callBeanMethod(Definition d) {
        Object owner = bean(definitions.stream()
                .filter(o -> o.method() == null && o.type() == d.owner()).findFirst().orElseThrow());
        return invokeAtStartup(d.owner().getSimpleName(), () -> {
            d.method().setAccessible(true);
            return d.method().invoke(owner, injected(d.method().getParameters(), d.owner()));
        });
    }

    private Object construct(Class<?> type) {
        Constructor<?>[] all = type.getDeclaredConstructors();
        Constructor<?> chosen = all.length == 1 ? all[0] : null;
        for (Constructor<?> c : all) {
            if (c.isAnnotationPresent(Autowired.class) || (chosen == null && c.getParameterCount() == 0)) {
                chosen = c;
            }
        }
        if (chosen == null) {
            throw new StartupFailure(type.getSimpleName() + " のコンストラクタが複数あり、どれを使うか決まりません");
        }
        Constructor<?> constructor = chosen;
        return invokeAtStartup(type.getSimpleName(), () -> {
            constructor.setAccessible(true);
            Object made = constructor.newInstance(injected(constructor.getParameters(), type));
            for (Field f : type.getDeclaredFields()) {
                Value value = f.getAnnotation(Value.class);
                if (value != null || f.isAnnotationPresent(Autowired.class)) {
                    f.setAccessible(true);
                    f.set(made, value != null ? resolve(value.value(), f.getType())
                            : beanOf(f.getType(), type.getSimpleName()));
                }
            }
            return made;
        });
    }

    private Object[] injected(Parameter[] parameters, Class<?> type) {
        Object[] values = new Object[parameters.length];
        for (int i = 0; i < values.length; i++) {
            Value value = parameters[i].getAnnotation(Value.class);
            values[i] = value != null ? resolve(value.value(), parameters[i].getType())
                    : beanOf(parameters[i].getType(), type.getSimpleName());
        }
        return values;
    }

    private interface Action {
        Object run() throws ReflectiveOperationException;
    }

    private static Object invokeAtStartup(String name, Action action) {
        try {
            return action.run();
        } catch (InvocationTargetException e) {
            throw new StartupFailure(name + " を作る途中で " + e.getCause());
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    // ---------------------------------------------------------------- 設定

    /** 環境変数が、設定ファイルより優先される。 */
    private String property(String name) {
        String env = name.replace("-", "").replace('.', '_').toUpperCase(Locale.ROOT);
        String value = input.env().get(env);
        return value != null ? value : input.file().get(name);
    }

    private Object resolve(String expression, Class<?> type) {
        String text = expression;
        if (expression.startsWith("${") && expression.endsWith("}")) {
            String inner = expression.substring(2, expression.length() - 1);
            int colon = inner.indexOf(':');
            String name = colon < 0 ? inner : inner.substring(0, colon);
            text = property(name);
            if (text == null) {
                if (colon < 0) {
                    throw new StartupFailure("設定 " + name + " がありません");
                }
                text = inner.substring(colon + 1);
            }
        }
        return convertSetting(expression, text, type);
    }

    private static Object convertSetting(String name, String text, Class<?> type) {
        try {
            return MiniApp.convert(name, text, type);
        } catch (BadRequest e) {
            throw new StartupFailure(e.getMessage());
        }
    }

    private Object bindProperties(Class<?> type) {
        ConfigurationProperties at = type.getAnnotation(ConfigurationProperties.class);
        String prefix = at.prefix().isEmpty() ? at.value() : at.prefix();
        if (!type.isRecord()) {
            throw new StartupFailure("この教材では @ConfigurationProperties を record に付けます: " + type.getSimpleName());
        }
        RecordComponent[] parts = type.getRecordComponents();
        Object[] values = new Object[parts.length];
        Class<?>[] types = new Class<?>[parts.length];
        for (int i = 0; i < parts.length; i++) {
            String name = prefix + "." + parts[i].getName().replaceAll("([A-Z])", "-$1").toLowerCase(Locale.ROOT);
            types[i] = parts[i].getType();
            values[i] = convertSetting(name, property(name), types[i]);
        }
        Object made = invokeAtStartup(type.getSimpleName(), () -> {
            Constructor<?> c = type.getDeclaredConstructor(types);
            c.setAccessible(true);
            return c.newInstance(values);
        });
        List<String> errors = type.isAnnotationPresent(Validated.class) ? MiniApp.validate(made) : List.of();
        if (!errors.isEmpty()) {
            throw new StartupFailure("設定 " + prefix + " が正しくありません（" + String.join("、", errors) + "）");
        }
        return made;
    }

    // ---------------------------------------------------------------- 要求に答える

    private void handle(Request request) {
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
        Object controller = beanOf(route.controller(), "");
        try {
            respond(call(controller, route.method(), arguments(route.method(), request, path)), route.method());
        } catch (BadRequest e) {
            MiniApp.answerWithReason(400, e.getMessage());
        } catch (Throwable e) {
            handleException(e, controller);
        }
    }

    private static Object call(Object target, Method method, Object... arguments) throws Throwable {
        method.setAccessible(true);
        try {
            return method.invoke(target, arguments);
        } catch (InvocationTargetException e) {
            throw e.getCause();
        }
    }

    private static void respond(Object result, Method method) {
        ResponseStatus status = method.getAnnotation(ResponseStatus.class);
        if (result instanceof ResponseEntity<?> entity) {
            MiniApp.answer(entity.statusCode(), entity.getBody());
        } else {
            MiniApp.answer(status == null ? 200 : status.value().value(), result);
        }
    }

    private Object[] arguments(Method method, Request request, Map<String, String> path) {
        Parameter[] parameters = method.getParameters();
        Object[] values = new Object[parameters.length];
        List<String> errors = new ArrayList<>();
        for (int i = 0; i < values.length; i++) {
            Parameter p = parameters[i];
            RequestParam query = p.getAnnotation(RequestParam.class);
            PathVariable variable = p.getAnnotation(PathVariable.class);
            if (p.isAnnotationPresent(RequestBody.class)) {
                values[i] = MiniApp.fromJson(request.body(), p.getType());
                if (p.isAnnotationPresent(Valid.class) || p.isAnnotationPresent(Validated.class)) {
                    errors.addAll(MiniApp.validate(values[i]));
                }
            } else if (variable != null) {
                String name = variable.value().isEmpty() ? p.getName() : variable.value();
                values[i] = MiniApp.convert(name, path.get(name), p.getType());
            } else {
                // 注釈の無い文字列や数は、本物でも @RequestParam(required = false) として扱われる
                String name = query == null || query.value().isEmpty() ? p.getName() : query.value();
                String text = request.query().get(name);
                if (text == null && query != null) {
                    if (!query.defaultValue().equals(RequestParam.NO_DEFAULT)) {
                        text = query.defaultValue();
                    } else if (query.required()) {
                        throw new BadRequest(name + ": 送られていません");
                    }
                }
                values[i] = MiniApp.convert(name, text, p.getType());
            }
            errors.addAll(MiniApp.check(p.getName(), values[i], p));
        }
        if (!errors.isEmpty()) {
            throw new BadRequest(String.join("、", errors));
        }
        return values;
    }

    private void handleException(Throwable error, Object controller) {
        List<Object> handlers = new ArrayList<>(List.of(controller));
        for (Definition d : definitions) {
            if (d.type().isAnnotationPresent(RestControllerAdvice.class)) {
                handlers.add(bean(d));
            }
        }
        for (Object handler : handlers) {
            Method best = null;
            for (Method m : methods(handler.getClass())) {
                Class<?> handled = handledBy(m, error);
                if (handled != null && (best == null || handledBy(best, error).isAssignableFrom(handled))) {
                    best = m;
                }
            }
            if (best != null) {
                try {
                    respond(best.getParameterCount() == 0 ? call(handler, best) : call(handler, best, error), best);
                } catch (Throwable e) {
                    MiniApp.answerWithReason(500, e.toString());
                }
                return;
            }
        }
        ResponseStatus status = error.getClass().getAnnotation(ResponseStatus.class);
        if (status != null) {
            MiniApp.answer(status.value().value(), null);
        } else {
            MiniApp.answerWithReason(500, error.toString());
        }
    }

    /** そのメソッドが受け持つ例外の型。受け持たなければ null。 */
    private static Class<?> handledBy(Method m, Throwable error) {
        ExceptionHandler at = m.getAnnotation(ExceptionHandler.class);
        if (at == null) {
            return null;
        }
        List<Class<?>> types = new ArrayList<>(List.of(at.value()));
        if (types.isEmpty()) {
            types.addAll(List.of(m.getParameterTypes()));
        }
        return types.stream().filter(t -> t.isInstance(error)).findFirst().orElse(null);
    }
}
