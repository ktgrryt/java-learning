package cafe;

import java.net.URL;
import java.net.URLClassLoader;

/** プラグインのJARを読むクラスローダー。 */
public class PluginLoader extends URLClassLoader {

    public PluginLoader(URL pluginJar, ClassLoader app) {
        super(new URL[] {pluginJar}, app);
    }

    /**
     * 自分のJARを先に探し、無ければ親（アプリ）に頼む。
     * TODO: 親から読むべきクラスまで、自分のJARから読んでいる
     */
    @Override
    protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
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
