package cafe.text;

/** 価格の書き方。アプリが使っているバージョン1。 */
public final class Format {
    public static final int VERSION = Integer.parseInt("1");

    private Format() {
    }

    public static String price(int yen) {
        return yen + "円";
    }
}
