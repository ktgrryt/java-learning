package plugin;

import cafe.api.Drink;
import cafe.text.Format;

/** プラグインが提供する飲み物。Formatのバージョン2で足されたメソッドを使う。 */
public class Latte implements Drink {
    @Override
    public String label() {
        return "ラテ " + Format.price(1200, "税込み");
    }
}
