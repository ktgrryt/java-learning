package cafe;

import cafe.api.Drink;
import cafe.text.Format;

import java.net.URI;
import java.nio.file.Path;

/** プラグインのJARを読み、飲み物をメニューに足すアプリ。引数は plugin.jar の場所。 */
public class Shop {
    public static void main(String[] args) throws Exception {
        URI jar = Path.of(args[0]).toUri();
        System.out.println("アプリ: ブレンド " + Format.price(500) + " [Format " + Format.VERSION + "]");

        try (PluginLoader loader = new PluginLoader(jar.toURL(), Shop.class.getClassLoader())) {
            Object made = loader.loadClass("plugin.Latte").getDeclaredConstructor().newInstance();
            System.out.println("約束が同じ: "
                    + (loader.loadClass("cafe.api.Drink") == Drink.class));
            Drink drink = (Drink) made;
            System.out.println("プラグイン: " + drink.label() + " [Format "
                    + loader.loadClass("cafe.text.Format").getField("VERSION").getInt(null) + "]");
        }
    }
}
