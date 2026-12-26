package jq.format;

/** SQLの字句を、位置を保ったまま扱う道具（{@link JavaText} のSQL版）。 */
public final class SqlText {

    private SqlText() {
    }

    /**
     * コメント（{@code -- …} と {@code /* … *}{@code /}）と文字列の中身を空白に置き換える。
     *
     * 文字数と改行の位置は変えない。ひな形のメモや、値の中に書いた語を、
     * 学習者が書いた構文として数えないために使う。
     */
    public static String blankOutCommentsAndStrings(String sql) {
        StringBuilder out = new StringBuilder(sql.length());
        int n = sql.length();
        int i = 0;
        while (i < n) {
            int end;
            if (sql.startsWith("--", i)) {
                end = sql.indexOf('\n', i);
            } else if (sql.startsWith("/*", i)) {
                end = sql.indexOf("*/", i + 2);
                end = end < 0 ? -1 : end + 2;
            } else if (sql.charAt(i) == '\'') {
                end = sql.indexOf('\'', i + 1);
                end = end < 0 ? -1 : end + 1;
            } else {
                out.append(sql.charAt(i++));
                continue;
            }
            end = end < 0 ? n : end;
            for (; i < end; i++) {
                out.append(sql.charAt(i) == '\n' ? '\n' : ' ');
            }
        }
        return out.toString();
    }
}
