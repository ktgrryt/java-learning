package cafe.ai;

import java.util.Set;

/** お店のメニュー。 */
public class Menu {
    private static final Set<String> ITEMS = Set.of("ラテ", "コーヒー", "紅茶");

    public boolean has(String item) {
        return item != null && ITEMS.contains(item);
    }
}
