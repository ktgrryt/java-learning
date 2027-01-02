package cafe.text;

import java.util.Locale;

/** 価格の書き方。プラグインが使っているバージョン2。桁区切りと税の区分が付く。 */
public final class Format {
    public static final int VERSION = Integer.parseInt("2");

    private Format() {
    }

    public static String price(int yen) {
        return String.format(Locale.ROOT, "%,d円", yen);
    }

    /** バージョン2で足されたメソッド。アプリ側のFormatには無い。 */
    public static String price(int yen, String tax) {
        return price(yen) + "（" + tax + "）";
    }
}
