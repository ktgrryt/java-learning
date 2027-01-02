package cafe;

import java.net.URL;
import java.net.URLClassLoader;

/** プラグインのJARを読むクラスローダー。 */
public class PluginLoader extends URLClassLoader {

    public PluginLoader(URL pluginJar, ClassLoader app) {
        super(new URL[] {pluginJar}, app);
    }

    /**
     * 約束（cafe.api）は、アプリと同じものを使うので親に頼む。
     * ほかは自分のJARを先に探し、無ければ親に頼む。
     */
    @Override
    protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
        if (name.startsWith("cafe.api.")) {
            return super.loadClass(name, resolve);
        }
        synchronized (getClassLoadingLock(name)) {
            Class<?> type = findLoadedClass(name);
            if (type == null) {
                try {
                    type = findClass(name);                  // 自分のJAR
                } catch (ClassNotFoundException e) {
                    type = super.loadClass(name, false);     // 親に頼む
                }
            }
            if (resolve) {
                resolveClass(type);
            }
            return type;
        }
    }
}
