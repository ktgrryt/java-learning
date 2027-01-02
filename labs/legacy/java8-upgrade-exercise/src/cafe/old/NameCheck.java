package cafe.old;

import java.lang.reflect.Field;

/** 名前の中の、全角の空白を数える。 */
public class NameCheck {
    public static int countWideSpaces(String name) throws Exception {
        // 昔の工夫: 1文字ずつ取り出すより速いので、Stringの中の配列を直接のぞく
        // TODO ②: JDKの中身は、もうのぞけない。公開されているメソッドで書く
        Field field = String.class.getDeclaredField("value");
        field.setAccessible(true);
        char[] chars = (char[]) field.get(name);

        int count = 0;
        for (char c : chars) {
            if (c == '\u3000') {
                count++;
            }
        }
        return count;
    }
}
