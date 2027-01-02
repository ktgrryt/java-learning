package cafe.old;

/** 名前の中の、全角の空白を数える。 */
public class NameCheck {
    public static int countWideSpaces(String name) {
        int count = 0;
        for (char c : name.toCharArray()) {
            if (c == '\u3000') {
                count++;
            }
        }
        return count;
    }
}
